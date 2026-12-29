/* 동행부 앱 headless Chrome(390×844) 실화면 E2E 검증 + 스크린샷
   usage: node test/browser.js   (mock Firebase: window.fetch 가로채기, 실제 네트워크 없음) */
const fs = require('fs');
const path = require('path');
const http = require('http');
const puppeteer = require('/workspace/uilab/node_modules/puppeteer');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(__dirname, 'shots');
const REPORT = path.join(__dirname, 'browser-report.json');
const CHROME = '/workspace/.cache/puppeteer/chrome/linux-160.0.8195.19/chrome-linux64/chrome';
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.jpg': 'image/jpeg' };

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

/* 페이지 안에 주입되는 가짜 Firebase (fetch 가로채기) */
function stubPage(seed) {
  const db = JSON.parse(JSON.stringify(seed || {}));
  window.__db = db; window.__net = [];
  Object.defineProperty(navigator, 'serviceWorker', { value: undefined, configurable: true });
  function getPath(p) { let cur = db; for (const s of p.split('/').filter(Boolean)) { if (cur == null || typeof cur !== 'object') return null; cur = cur[s]; } return cur === undefined ? null : JSON.parse(JSON.stringify(cur)); }
  function setPath(p, v) { const seg = p.split('/').filter(Boolean); let cur = db; for (let i = 0; i < seg.length - 1; i++) { if (cur[seg[i]] == null || typeof cur[seg[i]] !== 'object') cur[seg[i]] = {}; cur = cur[seg[i]]; } if (v == null) delete cur[seg[seg.length - 1]]; else cur[seg[seg.length - 1]] = JSON.parse(JSON.stringify(v)); }
  function mergeInto(obj, patch) { for (const k of Object.keys(patch)) { const v = patch[k]; if (v === null) delete obj[k]; else if (v && typeof v === 'object' && !Array.isArray(v)) { if (!obj[k] || typeof obj[k] !== 'object') obj[k] = {}; mergeInto(obj[k], v); } else obj[k] = JSON.parse(JSON.stringify(v)); } }
  let seq = 0;
  window.__extMock = {};
  const realFetch = window.fetch ? window.fetch.bind(window) : null;
  window.fetch = function (url, opt) {
    const u = String(url);
    /* data/krv/*.json 등 같은 출처 정적 파일은 로컬 테스트 서버에서 실제로 가져온다 */
    try {
      const abs = new URL(u, location.href);
      if (abs.origin === location.origin && realFetch) return realFetch(url, opt);
    } catch (e) {}
    if (u.indexOf('firebaseio.com/') < 0) {
      const hit = Object.keys(window.__extMock || {}).find((k) => u.indexOf(k) >= 0);
      if (!hit) return Promise.resolve({ ok: false, status: 0, json: () => Promise.resolve(null) });
      return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(window.__extMock[hit]) });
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

const results = { checks: [], errors: [], shots: [], netPaths: [], sizes: {} };
function check(cond, msg) { results.checks.push({ ok: !!cond, msg }); if (!cond) console.log('  ✗ ' + msg); else console.log('  ✓ ' + msg); }

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const { srv, port } = await serve(ROOT);
  const base = 'http://127.0.0.1:' + port + '/';
  process.env.LD_LIBRARY_PATH = '/workspace/.apt/root/usr/lib/x86_64-linux-gnu:/workspace/libdl/root/usr/lib/x86_64-linux-gnu';
  process.env.FONTCONFIG_PATH = process.env.FONTCONFIG_PATH || '/workspace/.apt/root/etc/fonts';
  const browser = await puppeteer.launch({ headless: 'new', executablePath: CHROME, protocolTimeout: 180000, args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu', '--hide-scrollbars', '--font-render-hinting=none', '--single-process', '--no-zygote'] });

  const page = await browser.newPage();
  page.on('console', (m) => { if (m.type() === 'error') results.errors.push('console: ' + m.text().slice(0, 300)); });
  page.on('pageerror', (e) => results.errors.push('pageerror: ' + String(e && e.message || e).slice(0, 300)));
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
  await page.evaluateOnNewDocument(stubPage, {});
  await page.setRequestInterception(true);
  page.on('request', (req) => { const u = req.url(); if (/^http:\/\/127\.0\.0\.1/.test(u) || /^data:/.test(u) || /^blob:/.test(u)) req.continue().catch(() => {}); else req.abort().catch(() => {}); });

  const shot = async (name) => {
    await sleep(260);
    const file = path.join(OUT, name + '.png');
    await page.screenshot({ path: file });
    results.shots.push(path.relative(ROOT, file));
    console.log('  📸 ' + name + '.png');
  };
  const wait = async (fn, arg, timeout) => page.waitForFunction(fn, { timeout: timeout || 8000 }, arg);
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
  const click = async (sel) => { await page.waitForSelector(sel, { visible: true, timeout: 6000 }); await page.$eval(sel, (el) => el.scrollIntoView({ block: 'center' })); await sleep(70); await page.click(sel); };
  const textOf = (sel) => page.$eval(sel, (e) => e.textContent.replace(/\s+/g, ' ').trim());
  const exists = (sel) => page.$(sel).then((e) => !!e);
  const overflow = async (label) => {
    const r = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth, bw: document.body.scrollWidth }));
    check(r.sw <= r.iw + 1 && r.bw <= r.iw + 1, label + ' 가로 넘침 없음 (' + r.sw + ' ≤ ' + r.iw + ')');
  };
  /* 1223-18: 홈 출석 퍼센트 옆 한 줄 요약(#homeAttMeta) + 카드 높이 불변 + 홈 카드 구분감(테두리) */
  const homeAttInfo = () => page.evaluate(() => {
    const meta = document.getElementById('homeAttMeta'), rate = document.getElementById('homeAttRate'), card = document.getElementById('homeAttCard');
    if (!meta || !rate || !card) return null;
    const mr = meta.getBoundingClientRect(), rr = rate.getBoundingClientRect(), cr = card.getBoundingClientRect();
    const cs = getComputedStyle(meta);
    const cardH = Math.round(cr.height);
    const prev = meta.style.display; meta.style.display = 'none';
    const cardHNoMeta = Math.round(card.getBoundingClientRect().height);
    meta.style.display = prev;
    const lineH = parseFloat(cs.lineHeight) || 16;
    const singleLine = mr.height <= Math.max(lineH + 4, 22) && mr.top >= rr.top - 4 && mr.bottom <= rr.bottom + 4;
    const cards = ['homeUpcomingEvents', 'homeAttCard', 'homeMissionCard', 'homeFineCard', 'homeFellowshipCard', 'homeAccCard'].map((id) => {
      const e = document.getElementById(id); if (!e) return null;
      const c = getComputedStyle(e);
      return { id, bw: parseFloat(c.borderLeftWidth), bc: c.borderLeftColor, bg: c.backgroundColor };
    }).filter(Boolean);
    return { txt: meta.textContent.trim(), rate: rate.textContent.trim(), singleLine, sameRow: mr.left >= rr.right - 1, cardH, cardHNoMeta, hInvariant: cardH === cardHNoMeta, inside: mr.left >= cr.left - 1 && mr.right <= cr.right + 1, clipped: meta.scrollWidth > meta.clientWidth + 1, whiteSpace: cs.whiteSpace, fontSize: cs.fontSize, pageOverflow: document.documentElement.scrollWidth > window.innerWidth + 1, cards };
  });
  /* 1223-18: 출석체크 날짜+요일 한 덩어리 · 🚫 제외 한 줄 체크 */
  const attDateRowInfo = () => page.evaluate(() => {
    const row = document.getElementById('attDateRow'); if (!row) return null;
    const els = ['#attDatePrev', '#attDatePick', '#attDateNext', '#attExclToggleBtn'].map((sel) => row.querySelector(sel));
    if (els.some((e) => !e)) return null;
    const rects = els.map((e) => e.getBoundingClientRect());
    const mid = (r) => (r.top + r.bottom) / 2;
    const centers = rects.map(mid);
    const txt = document.getElementById('attDateText'), dow = document.getElementById('attDateDow'), inp = document.getElementById('attDate');
    const tr = txt.getBoundingClientRect(), dr = dow.getBoundingClientRect();
    return { single: Math.max(...centers) - Math.min(...centers) <= 3, order: rects.map((r) => Math.round(r.left)), text: txt.textContent, dow: dow.textContent, dateVal: inp.value, dateType: inp.type, chunk: dr.left >= tr.right - 2 && dr.left - tr.right <= 4, fits: row.scrollWidth <= row.clientWidth + 1, h: Math.round(row.getBoundingClientRect().height), overflow: document.documentElement.scrollWidth <= window.innerWidth + 1, labels: [els[3].getAttribute('aria-label'), els[3].textContent.replace(/\s+/g, ' ').trim()] };
  });
  const checkAttDateRow = async (label, expText, expDow) => {
    const a = await attDateRowInfo();
    results['attDateRow_' + label] = a;
    const ordered = a && a.order[0] < a.order[1] && a.order[1] < a.order[2] && a.order[2] < a.order[3];
    check(!!a && a.single && ordered && a.text === expText && a.dow === expDow && a.dateVal === expText && a.dateType === 'date' && a.chunk && a.fits && a.overflow && a.h <= 40 && a.labels[0] === '출석일 제외', label + ' 출석체크 한 줄: ◀ ' + (a ? a.text + a.dow : '') + ' ▶ 🚫 ' + (a ? a.labels[1] : '') + ' · 날짜+요일 한 덩어리 · 높이 ' + (a ? a.h : 0) + 'px · 넘침 0');
    return a;
  };
  const checkHomeAtt = async (label) => {
    const h = await homeAttInfo();
    results['homeAtt_' + label] = h;
    check(!!h && /명 · /.test(h.txt) && h.sameRow && h.singleLine && h.hInvariant && h.inside && h.whiteSpace === 'nowrap' && h.fontSize === '12px' && !h.pageOverflow, label + ' 홈 출석 한 줄 요약: "' + (h ? h.rate + '  ' + h.txt : '') + '" · 퍼센트 옆 같은 줄 · 카드 높이 불변(' + (h ? h.cardH : 0) + 'px) · overflow 0');
    const tinted = h && h.cards && h.cards.length === 6 && h.cards.every((c) => c.bw >= 1 && c.bw <= 3) && h.cards.filter((c) => c.bc === 'rgb(59, 130, 246)').length === 2 && h.cards.filter((c) => c.bg === 'rgb(248, 250, 252)').length === 3 && h.cards.filter((c) => c.bg === 'rgb(255, 255, 255)').length === 3;
    check(!!tinted, label + ' 홈 카드 구분감: 6개 카드 또렷한 테두리 · 일정/출석 블루 좌측 포인트 · 흰색/쿨그레이 미세 구분');
    return h;
  };
  /* 하단 6개 탭이 뷰포트 안에서 겹침·잘림·넘침 없이 들어가는지 */
  const navFit = async (label) => {
    const info = await page.evaluate(() => {
      const btns = Array.from(document.querySelectorAll('#bnav .bnav-btn'));
      const vw = window.innerWidth;
      const rects = btns.map((b) => { const r = b.getBoundingClientRect(); return { l: r.left, r: r.right, w: r.width, sw: b.scrollWidth, cw: b.clientWidth }; });
      const labels = btns.map((b) => { const s = b.querySelector('span:last-child'); return { text: s ? s.textContent.trim() : '', sw: s ? s.scrollWidth : 0, cw: s ? s.clientWidth : 0 }; });
      let overlap = false;
      for (let i = 1; i < rects.length; i++) if (rects[i].l < rects[i - 1].r - 0.5) overlap = true;
      const inView = rects.every((r) => r.l >= -0.5 && r.r <= vw + 0.5);
      const clipped = labels.some((l) => l.sw > l.cw + 1) || rects.some((r) => r.sw > r.cw + 1);
      return { count: btns.length, overlap, inView, clipped, widths: rects.map((r) => Math.round(r.w)), labels: labels.map((l) => l.text), vw };
    });
    results['navFit_' + label] = info;
    check(info.count === 6 && !info.overlap && info.inView && !info.clipped, label + ' 하단 6탭 겹침·잘림·넘침 0 (' + info.widths.join('/') + 'px, vw ' + info.vw + ')');
  };

  const base0 = base;
  await page.goto(base0, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.gate-card', { timeout: 8000 });
  check(await exists('.gate-card'), '로그인 게이트 표시');
  check(await page.evaluate(() => document.getElementById('authGate').innerHTML.indexOf('Firebase') < 0 && document.getElementById('authGate').innerHTML.indexOf('보안 규칙') < 0 && !document.querySelector('#authGate .rules-pre')), '로그인 화면 Firebase 보안 규칙 안내 제거');
  check(await page.evaluate(() => { const h = document.querySelector('.gate-hero h1'); return !!h && h.textContent.indexOf('동행부') >= 0 && !!h.querySelector('.verse-ref') && h.querySelector('.verse-ref').textContent.trim() === '창 6:9' && document.getElementById('authGate').textContent.indexOf('노아의 사적은') < 0 && !document.querySelector('.gate-motto'); }), '로그인: 동행부 옆 창 6:9 · 긴 말씀 구절 제거');
  check(await page.evaluate(() => { const i = document.querySelector('.gate-logo img'); return !!i && i.getAttribute('src') === 'icon-192.png' && i.complete && i.naturalWidth === 192; }), '로그인 화면 로고 = 새 악수 아이콘(192) 로드');
  check(await exists('#installBtnGate'), '로그인 화면 📲 앱으로 설치 버튼');
  check(await page.evaluate(() => { const t = document.getElementById('fabTop'), b = document.getElementById('fabBottom'); return !!t && !!b && (t.getBoundingClientRect().width === 0 || t.offsetParent === null) && (b.getBoundingClientRect().width === 0 || b.offsetParent === null); }), '로그인 화면에서는 ↑ 맨 위·↓ 맨 아래 버튼 숨김(#appShell 밖 노출 없음)');
  check((await textOf('#installBtnGate')).indexOf('앱으로 설치') >= 0, '로그인 화면 설치 버튼 문구');
  // 헤드리스 크롬이 beforeinstallprompt를 잡았을 수 있어, 프롬프트 없는 환경(iOS/인앱 등)을 가정해 안내 모달 확인
  await page.evaluate(() => { TG.install.deferred = null; });
  await click('#installBtnGate');
  await page.waitForSelector('.modal-box', { timeout: 6000 });
  check((await textOf('.modal-box')).indexOf('홈 화면에 추가') >= 0, '프롬프트 없음 → 브라우저별 설치 안내 모달');
  await shot('14-install-guide');
  await click('.modal-x');
  await page.waitForFunction(() => !document.getElementById('modalRoot').innerHTML);
  await shot('01-login');

  /* ---------- 1. 첫 가입자 오너 자동 가입·로그인 ---------- */
  console.log('\n[1] 오너 첫 가입');
  await click('.gate-tab:nth-child(2)');
  await setVal('#signupId', 'choe');
  await setVal('#signupName', '최성영');
  await setVal('#signupPw', '1234');
  await setVal('#signupPw2', '1234');
  await click('#btnSignup');
  await page.waitForSelector('#appShell', { visible: true, timeout: 8000 });
  await wait(() => document.getElementById('whoami').textContent.indexOf('최성영') >= 0);
  check((await textOf('#whoami')).indexOf('오너') >= 0, '첫 가입자 오너 자동 로그인');
  check(await exists('.home-hero'), '홈 히어로 표시');
  const todayStr = await page.evaluate(() => TG.today());
  results.sizes.today = todayStr;
  check((await textOf('.home-hero')).indexOf('동행부') >= 0 && (await textOf('.home-hero')).indexOf('지어져') < 0, '홈 표어: 동행부만 (기존 지어져 가는 문구 제거)');
  check(await page.evaluate(() => { const v = document.querySelector('.home-hero .verse-ref'); const b = document.querySelector('.brand-name .verse-ref'); return !!v && v.textContent.trim() === '창 6:9' && !!b && b.textContent.trim() === '창 6:9' && document.getElementById('app').textContent.indexOf('노아의 사적은') < 0 && !document.querySelector('.hero-verse'); }), '홈 상단: 동행부 옆 작은 창 6:9 (긴 구절 제거)');
  check(await page.evaluate(() => document.querySelector('.home-hero').textContent.indexOf('에베소서 2:22') < 0), '기존 엡 2:22 문구 제거');
  // 앱 설치는 상단 헤더 작은 아이콘으로 (홈·관리 큰 버튼 제거)
  check(await exists('#installBtnTop'), '상단 헤더 작은 설치 아이콘 #installBtnTop');
  check(await page.evaluate(() => getComputedStyle(document.getElementById('installBtnTop')).display !== 'none'), '브라우저: 헤더 설치 아이콘 표시');
  check(await page.evaluate(() => { const b = document.getElementById('installBtnTop'); return b.getAttribute('title') === '앱으로 설치' && b.getAttribute('aria-label') === '앱으로 설치' && b.closest('.topbar') !== null; }), '헤더 설치 아이콘 title·aria-label·위치');
  check(!(await exists('#homeInstall')) && !(await exists('#installBtnHome')), '홈 큰 설치 버튼·카드 제거');
  check(await page.evaluate(() => { const i = document.querySelector('.topbar .brand-mark'); return !!i && i.tagName === 'IMG' && i.getAttribute('src') === 'icon-192.png' && i.naturalWidth === 192; }), '상단 로고 = 새 악수 아이콘 이미지');
  check(await page.evaluate(() => { const l = document.querySelector('link[rel="icon"]'); const a = document.querySelector('link[rel="apple-touch-icon"]'); return !!l && l.getAttribute('href') === 'icon-192.png' && !!a && a.getAttribute('href') === 'icon-192.png'; }), '파비콘·apple-touch-icon = 새 아이콘');
  // 하단 탭 순서(1223-05): 홈 · 미션 · 교제록 · 출석부 · 회계 · 관리
  const navInfo = await page.evaluate(() => Array.from(document.querySelectorAll('#bnav .bnav-btn')).map((b) => ({ tab: b.getAttribute('data-tab'), label: b.querySelector('span:last-child').textContent.trim() })));
  results.nav = navInfo;
  check(JSON.stringify(navInfo.map((x) => x.tab)) === JSON.stringify(['home', 'mission', 'fellowship', 'meeting', 'accounting', 'admin']), '하단 탭 순서: 홈→미션→교제록→출석부→회계→관리 (' + navInfo.map((x) => x.tab).join(',') + ')');
  check(JSON.stringify(navInfo.map((x) => x.label)) === JSON.stringify(['홈', '미션', '교제록', '출석부', '회계', '관리']), '하단 탭 이름: ' + navInfo.map((x) => x.label).join('·'));
  await navFit('390');
  // 홈 별도 기도 타이머·미션 하러가기 버튼 제거 + 로딩 문구 없음
  check(await page.evaluate(() => !document.querySelector('#app button[onclick*="openPrayer"]') && !document.querySelector('#app button[onclick*="setView(\'mine\')"]') && document.getElementById('app').textContent.indexOf('미션 하러 가기') < 0), '홈 별도 기도 타이머·미션 하러가기 버튼 제거');
  check(await page.evaluate(() => !document.getElementById('boot') && document.body.innerText.indexOf('불러오는 중') < 0), '로딩 오버레이·불러오는 중 문구 없음');
  // 홈 미션 진행률: 오늘 미션 / 이번 주 미션 분리
  check((await textOf('#homeTodayGroup')).indexOf('오늘 미션') >= 0, '홈 진행률 오늘 미션 그룹');
  check((await textOf('#homeWeekGroup')).indexOf('이번 주 미션') >= 0, '홈 진행률 이번 주 미션 그룹');
  check((await textOf('#homeTodayGroup')).indexOf('homeMission_') < 0 && await exists('#homeTodayGroup #homeMission_piece'), '홈 오늘 그룹에 매일 미션(조각말씀·맥체인·기도)');
  check(!(await exists('#homeTodayGroup #homeMission_thanks')) && await exists('#homeWeekGroup #homeMission_thanks'), '홈 이번 주 그룹에 주 1회 미션(감사일기)');
  // 1223-15: 홈 미션 항목 클릭 → 미션 탭으로 전환하지 않고 홈 위에 해당 미션 팝업만 열림 · 닫기 후 홈 유지
  for (const [mk, sheetSel] of [['mcheyne', '#mcDateInput'], ['prayer', '#prTimer'], ['piece', '#pieceText'], ['thanks', '#thanksText']]) {
    await click('#homeMission_' + mk);
    await page.waitForSelector('#missionSheet', { timeout: 6000 });
    await page.waitForSelector(sheetSel, { timeout: 6000 });
    check(await page.evaluate(() => TG.ui.tab === 'home' && !!document.getElementById('homeMissionCard')), '홈 ' + mk + ' 클릭 → 미션 탭 전환 없이 홈 화면 유지');
    check(await exists('#missionSheet') && await exists(sheetSel), '홈 ' + mk + ' 클릭 → 해당 미션 팝업 바로 열림 (' + sheetSel + ')');
    check(await page.evaluate(() => !!(history.state && history.state.tgModal)), '홈 ' + mk + ' 팝업 → history.pushState 상태');
    await click('#sheetCloseBtn');
    await wait(() => !document.getElementById('missionSheet'));
    check(await page.evaluate(() => TG.missions.sheetKey === null && TG.ui.tab === 'home' && !!document.getElementById('homeMissionCard')), '홈 ' + mk + ' 팝업 닫기 → 홈 화면 그대로');
    await page.waitForSelector('.home-hero', { timeout: 6000 });
  }
  // 1223-15: 홈 미션 팝업에서 뒤로가기(popstate) → 팝업만 닫히고 홈 유지
  await click('#homeMission_prayer');
  await page.waitForSelector('#missionSheet #prTimer', { timeout: 6000 });
  check(await page.evaluate(() => TG.ui.tab === 'home' && TG.missions.sheetKey === 'prayer'), '홈 기도 팝업 열림(뒤로가기 테스트)');
  await page.evaluate(() => history.back());
  await page.waitForFunction(() => !document.getElementById('missionSheet') && TG.missions.sheetKey === null, { timeout: 4000 });
  check(await page.evaluate(() => TG.ui.tab === 'home' && !!document.getElementById('homeMissionCard') && !!document.getElementById('homeAttRate')), '뒤로가기 → 팝업만 닫히고 홈 화면 그대로 복귀');
  // 1223-09: 홈 미션 카드 — 미션 → 버튼 대신 주간 현황 버튼 → 팝업 시트
  check(await exists('#homeWeeklyStatusBtn') && (await textOf('#homeWeeklyStatusBtn')) === '주간 현황', '홈 미션 카드 우측 상단 주간 현황 버튼');
  check(await page.evaluate(() => document.getElementById('homeMissionCard').textContent.indexOf('미션 →') < 0), '홈 미션 카드 미션 → 바로가기 버튼 제거');
  check(await page.evaluate(() => ['mcheyne', 'prayer', 'piece', 'thanks'].every((k) => !!document.getElementById('homeMission_' + k))), '홈 미션 4개 개별 항목 유지');
  await click('#homeWeeklyStatusBtn');
  await page.waitForSelector('#missionSheet #weeklyStatusTbl', { timeout: 6000 });
  check(await page.evaluate(() => TG.missions.sheetKey === 'weekly' && document.body.classList.contains('sheet-open') && !!(history.state && history.state.tgModal === 'mission:weekly')), '주간 현황 버튼 → 팝업 시트 열림 + history.pushState(mission:weekly)');
  const wsHead = await page.evaluate(() => Array.from(document.querySelectorAll('#weeklyStatusTbl thead th')).map((t) => t.textContent.trim()));
  check(JSON.stringify(wsHead) === JSON.stringify(['이름', '성경', '기도', '말씀', '감사']), '주간 현황 표 헤더: 이름·성경·기도·말씀·감사');
  const wsRows = await page.evaluate(() => Array.from(document.querySelectorAll('#weeklyStatusTbl tbody tr')).map((r) => r.textContent.replace(/\s+/g, ' ').trim()));
  results.weeklyRows = wsRows;
  check(wsRows.length === 1 && wsRows[0].indexOf('최성영') >= 0, '주간 현황 표: 참가자(최성영) 행 표시 — ' + wsRows.join(' | '));
  await overflow('390 주간현황 시트');
  await shot('02b-weekly-status');
  await page.evaluate(() => history.back());
  await page.waitForFunction(() => !document.getElementById('missionSheet') && TG.missions.sheetKey === null, { timeout: 4000 });
  check(await page.evaluate(() => TG.ui.tab === 'home'), '주간 현황 시트 뒤로가기 → 시트만 닫힘(홈 유지)');
  await click('#homeWeeklyStatusBtn');
  await page.waitForSelector('#weeklyGoAllBtn', { timeout: 4000 });
  await click('#weeklyGoAllBtn');
  await page.waitForFunction(() => TG.ui.tab === 'mission' && TG.ui.mView === 'all', { timeout: 4000 });
  check(true, '주간 현황 전체 정산 보기 → 미션 탭 전체 현황·벌금 이동');
  await page.evaluate(() => TG.app.go('home'));
  await page.waitForSelector('.home-hero', { timeout: 4000 });
  // 1223-07: 홈 심플 5카드 + 맥체인 카드 삭제
  check(await page.evaluate(() => !document.querySelector('.home-mc') && !document.getElementById('homeMc0') && document.getElementById('app').textContent.indexOf('오늘의 맥체인') < 0), '홈 맥체인 카드 삭제');
  const homeCardIds = await page.evaluate(() => ['homeAttCard', 'homeMissionCard', 'homeFineCard', 'homeFellowshipCard', 'homeAccCard'].map((id) => !!document.getElementById(id)));
  check(homeCardIds.every(Boolean), '홈 5개 카드(출석통계·미션·벌금·교제록·회계) 모두 표시');
  const homeCardOrder = await page.evaluate(() => ['homeAttCard', 'homeMissionCard', 'homeFineCard', 'homeFellowshipCard', 'homeAccCard'].map((id) => document.getElementById(id).getBoundingClientRect().top));
  check(homeCardOrder.every((t, i) => i === 0 || t > homeCardOrder[i - 1]), '홈 5개 카드 순서: 출석통계→미션→벌금→교제록→회계');
  const homeAttBtns = await page.evaluate(() => Array.from(document.querySelectorAll('#homeAttCard .home-att-btn')).map((b) => b.textContent.trim()));
  check(JSON.stringify(homeAttBtns) === JSON.stringify(['전체', '수(수요말씀)', '토(청년회교제)', '일(주일말씀)']), '홈 출석통계 미니 필터: 전체·수(수요말씀)·토(청년회교제)·일(주일말씀) (' + homeAttBtns.join(',') + ')');
  check(await exists('#homeAttRate') && !(await exists('#homeAttSub')) && await page.evaluate(() => { const c = document.getElementById('homeAttCard'); return c.textContent.indexOf('기록 모임') < 0 && c.textContent.indexOf('장기결석') < 0 && c.querySelectorAll('.card-sub').length === 0; }), '홈 출석통계: 큰 출석률 퍼센트만(상세 부제·잡다한 숫자 제거)');
  check(await page.evaluate(() => document.querySelectorAll('#homeAttCard .home-att-go').length === 3 && !!document.getElementById('homeAttQuick')), '홈 출석 카드: 이번 주 출첵 바로가기 3버튼 유지');
  check(/원$/.test(await textOf('#homeAccBalance')) && /원$/.test(await textOf('#homeMyFine')) && /원$/.test(await textOf('#homeAllFine')), '홈 벌금(내·전체)·회계 잔액 금액 표시');
  await click('#homeAttCard .home-att-btn[data-sf="sat"]');
  await wait(() => document.querySelector('#homeAttCard .home-att-btn[data-sf="sat"]').classList.contains('active'));
  check((await textOf('#homeAttCard')).indexOf('청년회교제') >= 0, '홈 출석통계 토요일 필터 전환');
  await click('#homeAttCard .home-att-btn[data-sf="all"]');
  await wait(() => document.querySelector('#homeAttCard .home-att-btn[data-sf="all"]').classList.contains('active'));
  check(await page.evaluate(() => TG.ui.tab === 'home' && !document.getElementById('missionSheet')), '홈 필터 버튼은 탭 이동을 일으키지 않음');
  await overflow('홈(390)');
  await checkHomeAtt('390');
  await sleep(2700);
  await shot('02-home');

  /* ---------- 2. 로그아웃 → 로그인 → 일반 회원 가입/승인/역할 ---------- */
  console.log('\n[2] 로그아웃·회원가입·승인·역할 변경');
  await click('.topbar .icon-btn[onclick="TG.auth.logout()"]');
  await page.waitForSelector('.gate-card', { visible: true });
  check(await page.evaluate(() => document.getElementById('authGate').innerHTML.indexOf('Firebase') < 0 && document.getElementById('authGate').innerHTML.indexOf('보안 규칙') < 0), '오너 생성 후에도 로그인 화면 Firebase 안내 없음');
  await setVal('#loginId', 'choe'); await setVal('#loginPw', '1234');
  await click('#btnLogin');
  await page.waitForSelector('#appShell', { visible: true, timeout: 8000 });
  check(true, '로그아웃 → 재로그인 성공');
  await click('.topbar .icon-btn[onclick="TG.auth.logout()"]'); await page.waitForSelector('.gate-card', { visible: true });
  await click('.gate-tab:nth-child(2)');
  await setVal('#signupId', 'kim'); await setVal('#signupName', '김임원'); await setVal('#signupPw', 'abcd'); await setVal('#signupPw2', 'abcd');
  await click('#btnSignup');
  await wait(() => document.getElementById('authMsg').textContent.indexOf('승인') >= 0);
  check((await textOf('#authMsg')).indexOf('가입 신청이 완료') >= 0, '일반 회원 가입 → 승인 대기 안내');
  await shot('03-signup-pending');
  // 승인 전 로그인 차단
  await setVal('#loginId', 'kim'); await setVal('#loginPw', 'abcd'); await click('#btnLogin');
  await wait(() => document.getElementById('authMsg').textContent.indexOf('승인 대기') >= 0);
  check(true, '승인 전 로그인 차단 메시지');
  // 오너 로그인 → 회원 관리 → 승인 → 임원 역할
  await setVal('#loginId', 'choe'); await setVal('#loginPw', '1234'); await click('#btnLogin');
  await page.waitForSelector('#appShell', { visible: true, timeout: 8000 });
  await click('.bnav-btn[data-tab="admin"]');
  await click('[data-ad="users"]');
  await wait(() => !!document.querySelector('.approve-btn'));
  // 1223-12: 회원 관리 최근 접속일 배지 — 오너(로그인 직후) = 오늘 HH:MM · 가입만 한 대기 회원 = 접속 기록 없음
  const seenUi = await page.evaluate(() => {
    const meKey = TG.auth.me().key;
    const my = document.querySelector('.user-card[data-user="' + meKey + '"] .user-last-seen');
    const kim = document.querySelector('.user-card[data-user="' + TG.ukey('kim') + '"] .user-last-seen');
    const dbSeen = (window.__db.together_users[meKey] || {}).lastSeenAt || 0;
    return {
      my: my ? my.textContent.trim() : '', title: my ? my.getAttribute('title') : '', none: kim ? kim.textContent.trim() : '',
      dbSeen: dbSeen, badges: document.querySelectorAll('.user-card .user-last-seen').length, cards: document.querySelectorAll('.user-card').length,
      fs: my ? parseFloat(getComputedStyle(my).fontSize) : 0
    };
  });
  results.lastSeenUi = seenUi;
  check(/^최근 접속 오늘 \d{2}:\d{2}$/.test(seenUi.my) && /^최근 접속: \d{4}\.\d{1,2}\.\d{1,2} \d{2}:\d{2}$/.test(seenUi.title) && seenUi.none === '접속 기록 없음' && seenUi.dbSeen > Date.now() - 120000 && seenUi.badges === seenUi.cards && seenUi.badges >= 2 && seenUi.fs >= 11 && seenUi.fs <= 12.5,
    '회원 관리: 최근 접속일 배지(.user-last-seen) — 로그인 직후 기록=오늘 HH:MM · 대기 회원=접속 기록 없음 · lastSeenAt DB 기록 (' + seenUi.my + ' / ' + seenUi.none + ')');
  await click('.approve-btn');
  await wait(() => !document.querySelector('.approve-btn') && !!document.querySelector('select.role-sel'));
  await page.select('select.role-sel', 'officer');
  await wait(() => document.querySelector('#app').textContent.indexOf('임원') >= 0 && !document.querySelector('.approve-btn'));
  check(await page.evaluate(() => { const u = TG.data.together_users[TG.ukey('kim')]; return u && u.role === 'officer' && u.status === 'approved'; }), '회원 승인 + 임원 역할 변경');
  await shot('04-admin-users');
  // 오너 로그아웃 → 김임원 로그인 확인
  await page.evaluate(() => TG.auth.logout()); await page.waitForSelector('.gate-card', { visible: true });
  await setVal('#loginId', 'kim'); await setVal('#loginPw', 'abcd'); await click('#btnLogin');
  await page.waitForSelector('#appShell', { visible: true, timeout: 8000 });
  check((await textOf('#whoami')).indexOf('김임원') >= 0, '임원 계정 로그인');
  // 임원(officer): 미션 설정 탭 자체가 없음 · 직접 호출 차단 · 보안 규칙 서브탭도 없음
  await click('.bnav-btn[data-tab="mission"]');
  check(!(await exists('[data-view="config"]')), '임원(officer): 미션 설정 세그먼트 버튼 없음');
  check(await exists('[data-view="mine"]'), '임원: 내 미션 탭은 표시');
  await page.evaluate(() => TG.missions.setView('config'));
  await wait(() => TG.ui.mView === 'mine');
  check(true, '임원: 미션 설정 직접 호출 → 내 미션으로 되돌림');
  check((await textOf('#toastRoot')).indexOf('오너·관리자만 열 수 있습니다.') >= 0, '임원: 미션 설정 차단 토스트');
  check(!(await exists('#cfgStart')) && !(await exists('#cfgSaveBtn')), '임원: 미션 설정 화면 미노출');
  await click('.bnav-btn[data-tab="admin"]');
  check(!(await exists('[data-ad="rules"]')), '임원(officer): 보안 규칙 서브탭 없음');
  await page.evaluate(() => TG.admin.setView('rules'));
  await wait(() => TG.ui.adView === 'me');
  check(!(await exists('#rulesPre')), '임원: 보안 규칙 직접 호출 차단');
  await page.evaluate(() => TG.auth.logout()); await page.waitForSelector('.gate-card', { visible: true });
  check(await page.evaluate(() => document.getElementById('authGate').innerHTML.indexOf('Firebase') < 0 && document.getElementById('authGate').innerHTML.indexOf('보안 규칙') < 0), '오너 생성 후에도 로그인 화면 Firebase 안내 없음');
  await setVal('#loginId', 'choe'); await setVal('#loginPw', '1234'); await click('#btnLogin');
  await page.waitForSelector('#appShell', { visible: true, timeout: 8000 });

  /* ---------- 3. 교제록 4개 서브탭: 일정·부서·임원·심방 ---------- */
  console.log('\n[3] 교제록');
  await click('.bnav-btn[data-tab="fellowship"]');
  const fTabs = await page.evaluate(() => Array.from(document.querySelectorAll('.f-seg .seg-btn')).map((b) => b.getAttribute('data-ft')));
  results.fTabs = fTabs;
  check(JSON.stringify(fTabs) === JSON.stringify(['events', 'dept', 'officer', 'visit']), '교제록 4개 서브탭: 일정→부서→임원→심방 (' + fTabs.join(',') + ')');
  check((await textOf('.f-seg')).indexOf('일정') >= 0 && (await textOf('.f-seg')).indexOf('부서 교제록') >= 0 && (await textOf('.f-seg')).indexOf('임원 교제록') >= 0 && (await textOf('.f-seg')).indexOf('심방 교제록') >= 0, '교제록 서브탭 라벨: 일정·부서·임원·심방');
  check(await page.evaluate(() => { const a = document.querySelector('.f-seg .seg-btn.active'); return !!a && a.getAttribute('data-ft') === 'events' && !!document.getElementById('evSection'); }), '교제록 기본 진입 서브탭 = 일정(events)');
  await click('[data-ft="officer"]');
  await click('#fNew_officer');
  await page.waitForSelector('#fTitle');
  await setVal('#fDate', '2026-12-20'); await setVal('#fTitle', '12월 임원 교제의 밤'); await setVal('#fPlace', '청년부실');
  await setVal('#fBody', '한 해를 돌아보며 감사 나눔\n기도제목: 청년회 부흥');
  // 1223-07: 임원 교제록 참석 임원 터치 칩 다중 선택
  check(await page.evaluate(() => !!document.querySelector('#fPeopleBox [data-p="최성영"]') && !!document.querySelector('#fPeopleBox [data-p="김임원"]') && !!document.getElementById('fPeopleAll') && !!document.getElementById('fPeopleNone')), '임원 교제록: 승인 임원 계정 터치 칩 + 전체 선택/해제');
  await click('#fPeopleBox [data-p="김임원"]');
  await wait(() => document.querySelector('#fPeopleBox [data-p="김임원"]').classList.contains('on'));
  check(await page.evaluate(() => TG.fellowship.form.people.indexOf('김임원') >= 0), '임원 칩 탭 한 번 → 참석 선택');
  await click('#fPeopleBox [data-p="최성영"]');
  await wait(() => document.querySelector('#fPeopleBox [data-p="최성영"]').classList.contains('on'));
  await click('#fPeopleNone');
  await wait(() => document.querySelectorAll('#fPeopleBox .person-toggle.on').length === 0);
  check(await page.evaluate(() => TG.fellowship.form.people.length === 0), '전체 해제 버튼');
  await click('#fPeopleAll');
  await wait(() => document.querySelectorAll('#fPeopleBox .person-toggle.on').length >= 2);
  check(await page.evaluate(() => TG.fellowship.form.people.indexOf('김임원') >= 0 && TG.fellowship.form.people.indexOf('최성영') >= 0), '전체 선택 버튼 → 임원 다중 선택');
  await click('#fSaveBtn');
  await wait(() => !document.getElementById('modalRoot').innerHTML && document.querySelector('#app').textContent.indexOf('12월 임원 교제의 밤') >= 0);
  check(await exists('.fcard'), '임원교제록 카드 표시');
  // 1223-11: 교제록 카드 기본 접힘 → 탭 펼침 → 다시 탭 접힘
  const fColl = await page.evaluate(() => { const c = document.querySelector('.fcard'); const d = c.querySelector('.fcard-detail'); const sum = c.querySelector('.fcard-sum'); const dr = d.getBoundingClientRect(); return { collapsed: c.classList.contains('collapsed'), hidden: d.hidden, sumTxt: sum.textContent.replace(/\s+/g, ' ').trim(), detailVisible: dr.height > 0, chev: (c.querySelector('.fcard-chev') || {}).textContent || '' }; });
  results.fCollapsed = fColl;
  check(fColl.collapsed && fColl.hidden && !fColl.detailVisible && fColl.sumTxt.indexOf('12월 임원 교제의 밤') >= 0 && fColl.sumTxt.indexOf('2026년 12월 20일') >= 0 && fColl.sumTxt.indexOf('최성영') >= 0 && fColl.chev === '▾', '교제록 카드 기본 접힘: 제목+날짜/작성자 한 줄+▾ · 본문 숨김');
  await click('.fcard .fcard-sum');
  const fOpen = await page.evaluate(() => { const c = document.querySelector('.fcard'); const d = c.querySelector('.fcard-detail'); return { open: c.classList.contains('open'), hidden: d.hidden, visible: d.getBoundingClientRect().height > 0, chev: (c.querySelector('.fcard-chev') || {}).textContent || '', hasActs: !!d.querySelector('.entry-acts .mini-btn') }; });
  check(fOpen.open && !fOpen.hidden && fOpen.visible && fOpen.chev === '▴' && fOpen.hasActs, '카드 탭 → 부드럽게 펼침(참석자·본문·수정/삭제 표시)');
  await click('.fcard .fcard-sum');
  const fClosed = await page.evaluate(() => { const c = document.querySelector('.fcard'); const d = c.querySelector('.fcard-detail'); return { collapsed: c.classList.contains('collapsed'), hidden: d.hidden, visible: d.getBoundingClientRect().height > 0 }; });
  check(fClosed.collapsed && fClosed.hidden && !fClosed.visible, '카드 다시 탭 → 접힘');
  await click('.fcard .fcard-sum');
  // 수정
  await click('.fcard .entry-acts .mini-btn');
  await page.waitForSelector('#fTitle');
  await setVal('#fTitle', '12월 임원 교제의 밤 (수정)');
  await click('#fSaveBtn');
  await wait(() => document.getElementById('app').textContent.indexOf('(수정)') >= 0);
  check(true, '임원교제록 수정');
  // 심방 교제록
  await click('[data-ft="visit"]');
  await click('#fNew_visit');
  await page.waitForSelector('#fTitle');
  await setVal('#fDate', '2026-12-18'); await setVal('#fTitle', '김성도 가정 심방'); await setVal('#fPlace', '가정');
  await setVal('#fBody', '따뜻한 차를 나누며 기도했습니다.');
  await click('#fSaveBtn');
  await wait(() => document.querySelector('#app').textContent.indexOf('김성도 가정 심방') >= 0);
  check(true, '심방 교제록 작성');
  // 검색
  await setVal('#fQ_visit', '없는검색어');
  await wait(() => document.querySelector('#fList_visit').textContent.indexOf('없는검색어') >= 0 || document.querySelector('#fList_visit').textContent.indexOf('없습니다') >= 0);
  check((await textOf('#fList_visit')).indexOf('없습니다') >= 0, '교제록 검색 필터');
  await setVal('#fQ_visit', '김성도');
  await wait(() => !!document.querySelector('#fList_visit .fcard'));
  await page.evaluate(() => { const t = document.getElementById('toastRoot'); if (t) t.innerHTML = ''; });
  await shot('05-fellowship');
  await overflow('교제(390)');

  /* ---------- 3b. 1223-16: 교제록 일정(목록·종류 필터·달력·종류 설정·날짜 팝업) ---------- */
  console.log('\n[3b] 1223-16 교제록 일정');
  await click('.bnav-btn[data-tab="fellowship"]');
  await click('[data-ft="events"]');
  await page.waitForSelector('#evSection');
  await sleep(200);
  const evChips0 = await page.evaluate(() => Array.from(document.querySelectorAll('#evFilter .ev-chip')).map((b) => b.textContent.trim()));
  results.evChips0 = evChips0;
  check(JSON.stringify(evChips0) === JSON.stringify(['전체', '교회', '청년회', '동행부']), '일정 종류 필터 칩: 전체·교회·청년회·동행부 (' + evChips0.join(',') + ')');
  check(await page.evaluate(() => { const d = document.querySelector('#evFilter .ev-chip[data-tid="church"] .ev-dot'); return !!d && getComputedStyle(d).backgroundColor === 'rgb(37, 99, 235)'; }), '종류 필터 칩 색 점(교회 파랑 #2563eb)');
  check(await page.evaluate(() => !!document.getElementById('evQ') && !!document.getElementById('evCalBtn') && !!document.getElementById('evAddBtn') && !!document.getElementById('evTypesBtn')), '일정 툴바: 검색·📆 달력·➕ 추가·⚙️ 종류 설정');
  // ➕ 추가: 여러 날 일정 + 체크리스트
  await click('#evAddBtn');
  await page.waitForSelector('#evFormModal');
  check(await page.evaluate(() => !!document.getElementById('evTitle') && !!document.getElementById('evType') && !!document.getElementById('evStart') && !!document.getElementById('evEnd') && !!document.getElementById('evTime') && !!document.getElementById('evPlace') && !!document.getElementById('evNote') && !!document.getElementById('evChkAddRowBtn')), '➕ 추가 → 일정 추가 모달(제목·종류·기간·시간·장소·메모·체크리스트)');
  await setVal('#evTitle', '청년회 겨울 수련회');
  await setVal('#evType', 'youth');
  await setVal('#evStart', '2026-12-26'); await setVal('#evEnd', '2026-12-27');
  await setVal('#evTime', '18:30'); await setVal('#evPlace', '순천교회'); await setVal('#evNote', '차량 8시 출발 · 준비물 챙기기');
  await click('#evChkAddRowBtn');
  await page.$eval('#evChkRows .ev-chk-edit', (el) => { el.value = '차량 준비'; el.dispatchEvent(new Event('input', { bubbles: true })); });
  await click('#evChkAddRowBtn');
  await page.$$eval('#evChkRows .ev-chk-edit', (els) => { const el = els[1]; el.value = '식사 준비'; el.dispatchEvent(new Event('input', { bubbles: true })); });
  await click('#evFormSaveBtn');
  await wait(() => !document.getElementById('modalRoot').innerHTML && document.getElementById('evList').textContent.indexOf('청년회 겨울 수련회') >= 0);
  check(await page.evaluate(() => {
    const evs = Object.values(window.__db.together_events || {}).filter((v) => v && typeof v === 'object' && v.title === '청년회 겨울 수련회');
    if (evs.length !== 1) return false;
    const e = evs[0];
    return e.typeId === 'youth' && e.start === '2026-12-26' && e.end === '2026-12-27' && e.time === '18:30' && e.place === '순천교회' && e.note.indexOf('차량 8시') >= 0 && Array.isArray(e.checklist) && e.checklist.length === 2 && e.checklist[0].text === '차량 준비' && e.checklist[0].done === false && e.author === '최성영' && e.createdAt > 0;
  }), '일정 저장: 종류·시작/종료·시간·장소·메모·체크리스트[{text,done}] → together_events');
  // 지난 일정(교회)·오늘 일정(동행부) 추가
  await click('#evAddBtn'); await page.waitForSelector('#evFormModal');
  await setVal('#evTitle', '교회 송년 감사예배'); await setVal('#evType', 'church'); await setVal('#evStart', '2026-12-20'); await setVal('#evEnd', '');
  await setVal('#evPlace', '본당'); await setVal('#evNote', '감사 나눔');
  await click('#evFormSaveBtn');
  await wait(() => !document.getElementById('modalRoot').innerHTML && document.getElementById('evList').textContent.indexOf('교회 송년 감사예배') >= 0);
  await click('#evAddBtn'); await page.waitForSelector('#evFormModal');
  await setVal('#evTitle', '동행부 정기 모임'); await setVal('#evType', 'together'); await setVal('#evStart', '2026-12-23'); await setVal('#evEnd', '');
  await setVal('#evTime', '19:00'); await setVal('#evPlace', '청년부실');
  await click('#evFormSaveBtn');
  await wait(() => !document.getElementById('modalRoot').innerHTML && document.getElementById('evList').textContent.indexOf('동행부 정기 모임') >= 0);
  const evTitles = await page.evaluate(() => Array.from(document.querySelectorAll('#evList .ev-card .ev-card-title')).map((e) => e.textContent.trim()));
  results.evTitles = evTitles;
  check(JSON.stringify(evTitles) === JSON.stringify(['동행부 정기 모임', '청년회 겨울 수련회', '교회 송년 감사예배']), '일정 정렬: 진행 중/예정 우선(다가오는 순) → 지난 일정 뒤로 (' + evTitles.join(' → ') + ')');
  const evIdY = await page.evaluate(() => { const es = Object.entries(window.__db.together_events).filter(([k, v]) => k.charAt(0) !== '_' && v && v.title === '청년회 겨울 수련회'); return es[0][0]; });
  const evIdPast = await page.evaluate(() => { const es = Object.entries(window.__db.together_events).filter(([k, v]) => k.charAt(0) !== '_' && v && v.title === '교회 송년 감사예배'); return es[0][0]; });
  results.evIds = { y: evIdY, past: evIdPast };
  check(await page.evaluate((id) => { const c = document.getElementById('ev-card-' + id); return !!c && c.textContent.indexOf('지난 일정') >= 0 && c.classList.contains('is-past'); }, evIdPast), '지난 일정 카드 배지(지난 일정) 표시');
  check(await page.evaluate((id) => { const c = document.getElementById('ev-card-' + id); return c.textContent.indexOf('12/26 (토) ~ 12/27 (일)') >= 0 && c.textContent.indexOf('청년회') >= 0 && c.classList.contains('open') && !c.querySelector('.ev-card-detail').hidden; }, evIdY), '여러 날 일정 카드: 12/26 (토) ~ 12/27 (일) · 종류 배지 · 저장 후 펼침');
  // 1225-52: 펼친 카드 — 요약 체크리스트는 CSS로 숨김(상세의 상호작용 체크리스트만)
  check(await page.evaluate((id) => { const c = document.getElementById('ev-card-' + id); const s = c.querySelector('.ev-card-sum-chk'); const box = c.querySelector('.ev-card-detail .ev-chk-box'); return c.classList.contains('open') && !!s && getComputedStyle(s).display === 'none' && !!box && box.getBoundingClientRect().width > 0; }, evIdY), '1225-52: 펼친 카드 → 요약 체크리스트 숨김(display:none) · 상세 체크리스트만 보임 · 중복 0');
  // 카드 접기 → 다시 펼침(체크리스트·수정/복사/삭제 버튼)
  await page.evaluate((id) => { document.querySelector('#ev-card-' + id + ' .ev-card-sum').click(); }, evIdY);
  await sleep(120);
  check(await page.evaluate((id) => { const c = document.getElementById('ev-card-' + id); return c.classList.contains('collapsed') && c.querySelector('.ev-card-detail').hidden; }, evIdY), '일정 카드 탭 → 접힘(상세 숨김)');
  // 1225-52: 접힌 카드 요약(.ev-card-sum)에 체크리스트 바로 표시 (390px)
  const sumChk390 = await page.evaluate((id) => {
    const c = document.getElementById('ev-card-' + id);
    const s = c.querySelector('.ev-card-sum-chk');
    const title = c.querySelector('.ev-card-sum .ev-card-title');
    const rs = s ? s.getBoundingClientRect() : null, rc = c.getBoundingClientRect();
    const items = s ? Array.from(s.querySelectorAll('.ev-card-sum-chk-item')) : [];
    return {
      collapsed: c.classList.contains('collapsed'), detailHidden: c.querySelector('.ev-card-detail').hidden,
      has: !!s, visible: !!s && getComputedStyle(s).display !== 'none' && rs.width > 0 && rs.height > 0,
      head: s ? s.querySelector('.ev-card-sum-chk-head').textContent.trim() : '',
      items: items.map((x) => x.textContent.trim()), doneFlags: items.map((x) => x.classList.contains('done')),
      inCard: !!rs && rs.left >= rc.left - 1 && rs.right <= rc.right + 1,
      afterTitle: !!s && !!title && title.nextElementSibling === s,
      inSum: !!s && !!s.closest('.ev-card-sum') && !!s.closest('.ev-card-sum-main'),
      inputs: s ? s.querySelectorAll('input,button,label').length : -1,
      otherCardsWithChk: Array.from(document.querySelectorAll('#evList .ev-card')).filter((x) => x.id !== 'ev-card-' + id).filter((x) => x.querySelector('.ev-card-sum-chk')).length,
      overflow: document.documentElement.scrollWidth > window.innerWidth + 1
    };
  }, evIdY);
  results.sumChk390 = sumChk390;
  check(sumChk390.collapsed && sumChk390.detailHidden && sumChk390.has && sumChk390.visible && sumChk390.head === '✅ 준비 체크리스트 0/2' && JSON.stringify(sumChk390.items) === JSON.stringify(['☐ 차량 준비', '☐ 식사 준비']) && JSON.stringify(sumChk390.doneFlags) === JSON.stringify([false, false]) && sumChk390.inCard && sumChk390.afterTitle && sumChk390.inSum && sumChk390.inputs === 0 && sumChk390.otherCardsWithChk === 0 && !sumChk390.overflow, '1225-52: 접힌 일정 카드 요약에 체크리스트 바로 표시(✅ 준비 체크리스트 0/2 · ☐ 차량 준비 · ☐ 식사 준비) · 제목 아래 · 카드 안 · 읽기 전용 · 넘침 0 · 체크리스트 없는 카드 미표시');
  await page.evaluate((id) => { document.querySelector('#ev-card-' + id + ' .ev-card-sum').click(); }, evIdY);
  await sleep(200);
  check(await page.evaluate((id) => { const c = document.getElementById('ev-card-' + id); return c.classList.contains('open') && !c.querySelector('.ev-card-detail').hidden && c.querySelectorAll('.ev-chk-box').length === 2 && !!c.querySelector('.ev-chk-add input') && !!c.querySelector('.ev-card-acts .mini-btn'); }, evIdY), '일정 카드 다시 탭 → 펼침(체크리스트·수정/복사/삭제 버튼)');
  check(await page.evaluate((id) => {
    const c = document.getElementById('ev-card-' + id);
    const s = c.querySelector('.ev-card-sum-chk');
    const boxes = Array.from(c.querySelectorAll('.ev-chk-box'));
    const visibleHeads = Array.from(c.querySelectorAll('.ev-chk-head, .ev-card-sum-chk-head')).filter((x) => x.getBoundingClientRect().width > 0 && x.getBoundingClientRect().height > 0);
    return c.classList.contains('open') && !!s && getComputedStyle(s).display === 'none' && boxes.length === 2 && boxes.every((b) => b.getBoundingClientRect().width > 0) && visibleHeads.length === 1;
  }, evIdY), '1225-52: 다시 펼침 → 요약 체크리스트 숨김 · 상세 체크리스트만 보임(체크박스 2개 · 체크리스트 헤더 1개)');
  await click('#evChkBox_' + evIdY + '_0');
  await wait((id) => { const e = window.__db.together_events[id]; return e && e.checklist && e.checklist[0] && e.checklist[0].done === true; }, evIdY);
  await wait((id) => document.getElementById('ev-card-' + id).textContent.indexOf('1/2') >= 0, evIdY, 3000);
  check(await page.evaluate((id) => document.getElementById('ev-card-' + id).textContent.indexOf('1/2') >= 0, evIdY), '체크리스트 체크 → 0ms 낙관적 반영(1/2) · DB done=true');
  await setVal('#evChkAdd_' + evIdY, '기도제목 나누기');
  await page.$eval('#evChkAdd_' + evIdY, (el) => { el.parentNode.querySelector('button').click(); });
  await wait((id) => window.__db.together_events[id].checklist.length === 3, evIdY);
  check(await page.evaluate((id) => window.__db.together_events[id].checklist[2].text === '기도제목 나누기', evIdY), '카드에서 체크리스트 항목 추가');
  await page.evaluate((id) => { document.querySelectorAll('#ev-card-' + id + ' .ev-chk-row')[1].querySelector('.ev-chk-del').click(); }, evIdY);
  await wait((id) => window.__db.together_events[id].checklist.length === 2, evIdY);
  check(await page.evaluate((id) => window.__db.together_events[id].checklist.map((x) => x.text).join(',') === '차량 준비,기도제목 나누기', evIdY), '카드에서 체크리스트 항목 삭제');
  // 1225-52: 체크·추가·삭제 뒤 접힌 카드 요약 체크리스트도 최신 상태(1/2 · ☑/☐) · 대표 스크린샷
  await page.evaluate((id) => { TG.events.open = {}; TG.app.render(); window.scrollTo(0, 0); }, evIdY);
  await sleep(220);
  const sumChk390b = await page.evaluate((id) => {
    const c = document.getElementById('ev-card-' + id);
    const s = c.querySelector('.ev-card-sum-chk');
    const items = s ? Array.from(s.querySelectorAll('.ev-card-sum-chk-item')) : [];
    const r = s ? s.getBoundingClientRect() : null;
    const done = items.find((x) => x.classList.contains('done'));
    return { collapsed: c.classList.contains('collapsed'), vis: !!s && getComputedStyle(s).display !== 'none' && r.width > 0 && r.height > 0, head: s ? s.querySelector('.ev-card-sum-chk-head').textContent.trim() : '', items: items.map((x) => x.textContent.trim()), doneFlags: items.map((x) => x.classList.contains('done')), inView: !!r && r.left >= 0 && r.right <= window.innerWidth + 1, strike: !!done && getComputedStyle(done).textDecorationLine.indexOf('line-through') >= 0 };
  }, evIdY);
  results.sumChk390b = sumChk390b;
  check(sumChk390b.collapsed && sumChk390b.vis && sumChk390b.head === '✅ 준비 체크리스트 1/2' && JSON.stringify(sumChk390b.items) === JSON.stringify(['☑ 차량 준비', '☐ 기도제목 나누기']) && JSON.stringify(sumChk390b.doneFlags) === JSON.stringify([true, false]) && sumChk390b.inView && sumChk390b.strike, '1225-52: 체크·추가·삭제 뒤 접힌 카드 요약도 최신 1/2 · ☑ 차량 준비(취소선) · ☐ 기도제목 나누기 (' + sumChk390b.head + ' | ' + sumChk390b.items.join(' / ') + ')');
  await page.evaluate((id) => { document.getElementById('ev-card-' + id).scrollIntoView({ block: 'center' }); }, evIdY);
  await sleep(160);
  await page.evaluate(() => { const t = document.getElementById('toastRoot'); if (t) t.innerHTML = ''; });
  await shot('ev_card_chk_390');
  await overflow('일정 카드 체크리스트(390)');
  await page.evaluate((id) => { TG.events.open = {}; TG.events.open[id] = true; TG.app.render(); window.scrollTo(0, 0); }, evIdY);
  await sleep(200);
  await page.evaluate(() => window.scrollTo(0, 0));
  await sleep(280);
  await page.evaluate(() => { const t = document.getElementById('toastRoot'); if (t) t.innerHTML = ''; });
  await sleep(120);
  await shot('05-fellowship-events');
  await overflow('일정(390)');
  // 검색 · 종류 필터
  await setVal('#evQ', '수련회');
  await wait(() => document.querySelectorAll('#evList .ev-card').length === 1 && document.getElementById('evList').textContent.indexOf('청년회 겨울 수련회') >= 0);
  check(true, '일정 검색: 제목 일치 1건');
  await setVal('#evQ', '없는검색어');
  await wait(() => document.getElementById('evList').textContent.indexOf('없습니다') >= 0);
  check((await textOf('#evList')).indexOf('검색·종류 조건에 맞는 일정이 없습니다.') >= 0, '일정 검색: 불일치 안내');
  await setVal('#evQ', '');
  await wait(() => document.querySelectorAll('#evList .ev-card').length === 3);
  await click('#evFilter .ev-chip[data-tid="church"]');
  await wait(() => document.querySelectorAll('#evList .ev-card').length === 1 && document.getElementById('evList').textContent.indexOf('교회 송년 감사예배') >= 0);
  check(await page.evaluate(() => document.querySelector('#evFilter .ev-chip[data-tid="church"]').classList.contains('active')), '종류 필터 칩: 교회 → 교회 일정 1건만 표시');
  await click('#evFilter .ev-chip[data-tid="all"]');
  await wait(() => document.querySelectorAll('#evList .ev-card').length === 3);
  check(true, '종류 필터 칩: 전체 → 3건');
  // 📆 달력 보기
  await click('#evCalBtn');
  await page.waitForSelector('#evCal');
  await sleep(200);
  check(await page.evaluate(() => document.getElementById('evCalLabel').textContent === '2026년 12월' && document.querySelectorAll('#evCal .ev-cal-cell[data-date]').length === 31 && !!document.getElementById('evCalPrev') && !!document.getElementById('evCalNext')), '📆 달력 토글 → 2026년 12월 달력(31칸 · ◀▶ 월 이동)');
  const calWk = await page.evaluate((o) => {
    const w1 = document.querySelector('.ev-cal-bar[data-eid="' + o.y + '"][data-date="2026-12-26"]');
    const w2 = document.querySelector('.ev-cal-bar[data-eid="' + o.y + '"][data-date="2026-12-27"]');
    const past = document.querySelector('.ev-cal-bar.past[data-eid="' + o.past + '"]');
    const sunCell = document.querySelector('.ev-cal-cell[data-date="2026-12-20"]'), satCell = document.querySelector('.ev-cal-cell[data-date="2026-12-26"]'), holiCell = document.querySelector('.ev-cal-cell[data-date="2026-12-25"]');
    const cs = (e) => e ? getComputedStyle(e) : null;
    return {
      w1: w1 ? { col: w1.getAttribute('data-colstart'), span: w1.getAttribute('data-colspan'), contR: w1.classList.contains('cont-r'), contL: w1.classList.contains('cont-l'), clip: cs(w1).textOverflow, fs: cs(w1).fontSize, gridCol: w1.style.gridColumn } : null,
      w2: w2 ? { col: w2.getAttribute('data-colstart'), span: w2.getAttribute('data-colspan'), contL: w2.classList.contains('cont-l'), contR: w2.classList.contains('cont-r') } : null,
      lanes: Array.from(document.querySelectorAll('.ev-cal-bar[data-eid="' + o.y + '"]')).map(b => b.getAttribute('data-lane')),
      past: !!past && parseFloat(cs(past).opacity) <= 0.6,
      sunNum: sunCell ? cs(sunCell.querySelector('.ev-cal-num')).color : '', satNum: satCell ? cs(satCell.querySelector('.ev-cal-num')).color : '',
      holi: holiCell ? holiCell.querySelector('.ev-cal-holi').textContent : '', holiCls: holiCell ? holiCell.className : '', holiNum: holiCell ? cs(holiCell.querySelector('.ev-cal-num')).color : '', holiFs: holiCell ? cs(holiCell.querySelector('.ev-cal-holi')).fontSize : '', holiClip: holiCell ? cs(holiCell.querySelector('.ev-cal-holi')).textOverflow : '',
      weeks: document.querySelectorAll('.ev-cal-week').length, dows: document.querySelectorAll('#evCal .ev-cal-dow').length, overflow: document.documentElement.scrollWidth <= window.innerWidth + 1
    };
  }, results.evIds);
  results.calWk = calWk;
  check(!!calWk.w1 && calWk.w1.col === '7' && calWk.w1.span === '1' && calWk.w1.contR && calWk.w1.clip === 'clip' && calWk.w1.fs === '9.5px' && !!calWk.w2 && calWk.w2.col === '1' && calWk.w2.span === '1' && calWk.w2.contL && calWk.weeks === 5 && calWk.dows === 7 && calWk.overflow, '달력: 여러 날 일정이 주 단위 이어진 막대(26일 주 7열→다음 주 1열) · 이어짐 직각 · 말줄임 clip 9.5px');
  check(calWk.lanes.length === 2 && calWk.past, '달력: 이어지는 두 주 막대 각 레인 0 · 지난 일정 막대 흐리게(opacity .55)');
  check(calWk.sunNum === 'rgb(220, 38, 38)' && calWk.satNum === 'rgb(37, 99, 235)' && calWk.holi === '성탄절' && calWk.holiCls.indexOf('holiday') >= 0 && calWk.holiNum === 'rgb(220, 38, 38)' && calWk.holiFs === '8px' && calWk.holiClip === 'clip', '달력: 일요일 빨강·토요일 파랑 · 12/25 성탄절 빨간 날짜+이름(8px·clip)');
  await page.evaluate(() => window.scrollTo(0, 0));
  await sleep(280);
  await page.evaluate(() => { const t = document.getElementById('toastRoot'); if (t) t.innerHTML = ''; });
  await sleep(120);
  await shot('05b-fellowship-events-cal');
  await overflow('일정 달력(390)');
  await click('#evCalNext');
  await wait(() => document.getElementById('evCalLabel').textContent === '2027년 1월');
  await click('#evCalPrev');
  await wait(() => document.getElementById('evCalLabel').textContent === '2026년 12월');
  check(true, '달력 ◀▶ 월 이동');
  // 1223-19: 오늘 버튼 · 달력 좌우 스와이프 달 이동(서브탭 스와이프로 새지 않음)
  check(await page.evaluate(() => !!document.getElementById('evCalToday') && document.getElementById('evCalToday').textContent.trim() === '오늘'), '달력 헤더 오늘 버튼(#evCalToday)');
  await click('#evCalNext');
  await wait(() => document.getElementById('evCalLabel').textContent === '2027년 1월');
  await click('#evCalToday');
  await wait(() => document.getElementById('evCalLabel').textContent === '2026년 12월');
  check(await page.evaluate(() => TG.events.state.ym === '2026-12' && !!document.querySelector('#evCal .ev-cal-cell.today[data-date="2026-12-23"]')), '오늘 버튼 → 이번 달(2026년 12월) 복귀 · 오늘 날짜 칸 강조');
  const swipeCal = async (x0, x1) => {
    await page.evaluate((a) => {
      const el = document.querySelector('#evCal .ev-cal-cell[data-date]');
      const mk = (type, x) => {
        const t = new Touch({ identifier: 1, target: el, clientX: x, clientY: 300, pageX: x, pageY: 300, screenX: x, screenY: 300 });
        return new TouchEvent(type, { bubbles: true, cancelable: true, touches: type === 'touchend' ? [] : [t], targetTouches: type === 'touchend' ? [] : [t], changedTouches: [t] });
      };
      el.dispatchEvent(mk('touchstart', a.x0));
      el.dispatchEvent(mk('touchmove', a.x1));
      el.dispatchEvent(mk('touchend', a.x1));
    }, { x0, x1 });
    await sleep(160);
  };
  await swipeCal(320, 120);
  check(await page.evaluate(() => document.getElementById('evCalLabel').textContent === '2027년 1월' && TG.ui.fellowshipType === 'events' && document.getElementById('evCalGrid').classList.contains('ev-cal-slide-next')), '달력 왼쪽 스와이프 → 다음 달(2027년 1월) · 방향 슬라이드 · 교제록 서브탭 그대로');
  await swipeCal(120, 320);
  check(await page.evaluate(() => document.getElementById('evCalLabel').textContent === '2026년 12월' && TG.ui.fellowshipType === 'events' && document.getElementById('evCalGrid').classList.contains('ev-cal-slide-prev')), '달력 오른쪽 스와이프 → 이전 달(2026년 12월) · 서브탭 그대로');
  // 1223-19: 빈 날짜 칸 탭 → 그 날짜로 일정 추가 폼 바로 열기
  await page.evaluate(() => { const c = document.querySelector('#evCal .ev-cal-cell[data-date="2026-12-22"]'); c.scrollIntoView({ block: 'center' }); c.click(); });
  await page.waitForSelector('#evFormModal');
  check(await page.evaluate(() => document.getElementById('evFormModal').textContent.indexOf('일정 추가') >= 0 && document.getElementById('evStart').value === '2026-12-22' && document.getElementById('evEnd').value === '2026-12-22' && !!document.getElementById('evRepeat') && !!document.getElementById('evRepeatUntil')), '빈 날짜 칸 탭 → 2026-12-22 자동 입력된 일정 추가 폼(+반복 선택)');
  await click('#evFormModal .modal-actions .btn.ghost');
  await wait(() => !document.getElementById('modalRoot').innerHTML);
  // 날짜 칩 탭 → #evDaySheet 팝업
  await page.evaluate((id) => { const b = document.querySelector('.ev-cal-bar[data-date="2026-12-26"][data-eid="' + id + '"]'); b.scrollIntoView({ block: 'center' }); b.click(); }, evIdY);
  await page.waitForSelector('#evDaySheet');
  await sleep(250);
  const dayInfo = await page.evaluate(() => ({ title: document.getElementById('evDayTitle').textContent.replace(/\s+/g, ' ').trim(), body: document.getElementById('evDayBody').textContent, go: document.querySelectorAll('#evDayBody .ev-day-go').length, items: document.querySelectorAll('#evDayBody .ev-day-item').length, push: !!(history.state && history.state.tgModal) }));
  results.evDay = dayInfo;
  check(dayInfo.title.indexOf('2026년 12월 26일 (토)') >= 0 && dayInfo.body.indexOf('청년회 겨울 수련회') >= 0 && dayInfo.body.indexOf('차량 준비') >= 0 && dayInfo.body.indexOf('순천교회') >= 0 && dayInfo.items === 1 && dayInfo.go === 1, '날짜 칩 탭 → #evDaySheet: 그날 일정 목록·내용·체크리스트·카드로 이동');
  await page.evaluate(() => { const t = document.getElementById('toastRoot'); if (t) t.innerHTML = ''; });
  await sleep(120);
  await shot('05d-fellowship-events-day');
  await overflow('일정 날짜 팝업(390)');
  // 뒤로가기(popstate) → 팝업만 닫힘
  await page.evaluate(() => history.back());
  await wait(() => !document.getElementById('evDaySheet'));
  check(await page.evaluate(() => TG.ui.tab === 'fellowship' && TG.ui.fellowshipType === 'events' && !!document.getElementById('evSection') && !!document.getElementById('evCal')), '뒤로가기 → 날짜 팝업만 닫히고 일정·달력 화면 유지');
  // 1223-19: 날짜 팝업 '＋ 이 날 일정 추가' → 팝업 닫고 그 날짜로 폼(반복 선택 포함)
  await page.evaluate(() => TG.events.openDay('2026-12-26'));
  await page.waitForSelector('#evDaySheet');
  check(await page.evaluate(() => !!document.getElementById('evDayAdd') && document.getElementById('evDayAdd').textContent.indexOf('이 날 일정 추가') >= 0), '날짜 팝업 하단 ＋ 이 날 일정 추가(#evDayAdd)');
  await sleep(150);
  await click('#evDayAdd');
  await page.waitForSelector('#evFormModal');
  await sleep(160);
  check(await page.evaluate(() => !document.getElementById('evDaySheet') && document.getElementById('evStart').value === '2026-12-26' && document.getElementById('evEnd').value === '2026-12-26' && !!document.getElementById('evRepeat')), '＋ 이 날 일정 추가 → 팝업 닫고 2026-12-26 자동 입력 폼');
  check(await page.evaluate(() => JSON.stringify(Array.from(document.querySelectorAll('#evRepeat option')).map((o) => o.textContent.trim())) === JSON.stringify(['반복 안 함', '매주', '격주', '매월', '매년'])), '일정 폼 반복 선택 5종(반복 안 함·매주·격주·매월·매년)');
  await page.evaluate(() => { const t = document.getElementById('toastRoot'); if (t) t.innerHTML = ''; });
  await sleep(120);
  await shot('05e-fellowship-events-form');
  await overflow('일정 추가 폼(390)');
  await click('#evFormModal .modal-actions .btn.ghost');
  await wait(() => !document.getElementById('modalRoot').innerHTML);
  // 날짜 칸 탭 → 카드로 이동
  await page.evaluate(() => { const c = document.querySelector('#evCal .ev-cal-cell[data-date="2026-12-27"]'); c.scrollIntoView({ block: 'center' }); c.click(); });
  await page.waitForSelector('#evDaySheet');
  check((await textOf('#evDayTitle')).indexOf('2026년 12월 27일 (일)') >= 0 && (await textOf('#evDayBody')).indexOf('청년회 겨울 수련회') >= 0, '날짜 칸 탭 → 그날 일정 팝업(연속 둘째 날)');
  await click('.ev-day-go');
  await wait(() => !document.getElementById('evDaySheet'));
  check(await page.evaluate((id) => { const c = document.getElementById('ev-card-' + id); return !!c && c.classList.contains('open') && c.getBoundingClientRect().top >= -5 && c.getBoundingClientRect().top < window.innerHeight; }, evIdY), '카드로 이동 ↓ → 팝업 닫고 해당 일정 카드 펼침·스크롤');
  await click('#evCalBtn');
  await wait(() => !document.getElementById('evCal'));
  check(true, '📆 달력 접기');
  // 1223-19: 반복 일정 저장(매주·종료일) → 카드 🔁 배지·종일·달력 회차 전개 → 원본 삭제 시 전체 반영
  await click('#evAddBtn');
  await page.waitForSelector('#evFormModal');
  await setVal('#evTitle', '수요 기도회');
  await setVal('#evType', 'church');
  await setVal('#evStart', '2026-12-16'); await setVal('#evEnd', '');
  await setVal('#evRepeat', 'weekly'); await setVal('#evRepeatUntil', '2027-02-28');
  await click('#evFormSaveBtn');
  await wait(() => !document.getElementById('modalRoot').innerHTML && document.getElementById('evList').textContent.indexOf('수요 기도회') >= 0);
  const evIdRep = await page.evaluate(() => { const es = Object.entries(window.__db.together_events).filter(([k, v]) => k.charAt(0) !== '_' && v && v.title === '수요 기도회'); return es.length === 1 ? es[0][0] : ''; });
  results.evIdRep = evIdRep;
  check(await page.evaluate((id) => { const e = window.__db.together_events[id]; const c = document.getElementById('ev-card-' + id); return !!e && e.repeat === 'weekly' && e.repeatUntil === '2027-02-28' && e.start === '2026-12-16' && !!c && c.textContent.indexOf('🔁 매주') >= 0 && c.textContent.indexOf('종일') >= 0 && c.textContent.indexOf('오늘') >= 0; }, evIdRep), '반복 일정 저장: repeat=weekly · repeatUntil=2027-02-28 · 카드 🔁 매주·종일·오늘 배지');
  await click('#evCalBtn');
  await page.waitForSelector('#evCal');
  await sleep(200);
  check(await page.evaluate((id) => { const w1 = document.querySelector('.ev-cal-bar[data-eid="' + id + '"][data-date="2026-12-16"]'), w2 = document.querySelector('.ev-cal-bar[data-eid="' + id + '"][data-date="2026-12-30"]'); return !!w1 && !!w2 && document.querySelectorAll('.ev-cal-bar[data-eid="' + id + '"]').length === 3; }, evIdRep), '달력 2026년 12월: 매주 반복 회차 막대 3개(12/16·23·30) 가상 전개');
  await click('#evCalNext');
  await wait(() => document.getElementById('evCalLabel').textContent === '2027년 1월');
  check(await page.evaluate((id) => document.querySelectorAll('.ev-cal-bar[data-eid="' + id + '"]').length === 4 && !!document.querySelector('.ev-cal-bar[data-eid="' + id + '"][data-date="2027-01-06"]'), evIdRep), '달력 2027년 1월: 매주 반복 회차 4개(1/6·13·20·27) 전개');
  await click('#evCalToday');
  await wait(() => document.getElementById('evCalLabel').textContent === '2026년 12월');
  await click('#evCalBtn');
  await wait(() => !document.getElementById('evCal'));
  await page.evaluate((id) => { const c = document.getElementById('ev-card-' + id); if (c) { const d = c.querySelector('.ev-card-detail'); if (d && d.hidden) c.querySelector('.ev-card-sum').click(); c.scrollIntoView({ block: 'center' }); } }, evIdRep);
  await sleep(180);
  await click('#evDel_' + evIdRep);
  await page.waitForSelector('#confirmOk');
  await click('#confirmOk');
  await wait((id) => !window.__db.together_events[id], evIdRep);
  await sleep(160);
  check(await page.evaluate((id) => !document.getElementById('ev-card-' + id) && document.getElementById('evList').textContent.indexOf('수요 기도회') < 0, evIdRep), '반복 원본 삭제 → 카드·반복 회차 전체 사라짐');
  // ⚙️ 종류 설정 모달
  await page.evaluate(() => window.scrollTo(0, 0));
  await click('#evTypesBtn');
  await page.waitForSelector('#evTypesModal');
  await sleep(200);
  check(await page.evaluate(() => document.querySelectorAll('#evTypesBody .ev-type-row').length === 3 && document.querySelectorAll('#evTypesBody .ev-type-row .ev-swatch').length === 24 && !!document.getElementById('evTypeNewName') && !!document.getElementById('evTypeAddBtn')), '⚙️ 종류 설정 모달(#evTypesModal): 기본 3종 · 색상 프리셋 8개 · 새 종류 추가');
  await page.evaluate(() => { const t = document.getElementById('toastRoot'); if (t) t.innerHTML = ''; });
  await sleep(120);
  await shot('05c-fellowship-events-types');
  await overflow('일정 종류 설정(390)');
  await setVal('#evTypeNewName', '특별집회');
  await click('#evNewSwatches .ev-swatch[data-key="amber"]');
  await click('#evTypeAddBtn');
  await wait(() => Array.isArray(window.__db.together_events._types) && window.__db.together_events._types.length === 4);
  const newTypeId = await page.evaluate(() => { const t = window.__db.together_events._types[3]; return t && t.id; });
  results.evNewTypeId = newTypeId;
  check(await page.evaluate((id) => { const t = window.__db.together_events._types[3]; const row = document.querySelector('#evTypesBody .ev-type-row[data-tid="' + id + '"]'); return !!id && t.name === '특별집회' && t.color === '#d97706' && t.bg === '#fef3c7' && !!row && row.querySelectorAll('.ev-swatch').length === 8; }, newTypeId), '종류 추가: 이름+프리셋 색(주황) → _types 저장 · 모달 갱신');
  await setVal('#evTypeName_' + newTypeId, '특별 행사');
  await wait((id) => window.__db.together_events._types.some((t) => t.id === id && t.name === '특별 행사'), newTypeId);
  check(true, '종류 이름 변경 → _types 저장');
  await click('#evTypesBody .ev-type-row[data-tid="' + newTypeId + '"] .ev-swatch[data-key="teal"]');
  await wait((id) => window.__db.together_events._types.some((t) => t.id === id && t.color === '#0891b2'), newTypeId);
  check(true, '종류 색 변경(청록) → _types 저장');
  await click('#evTypesBody .ev-type-row[data-tid="' + newTypeId + '"] .ev-type-del');
  await page.waitForSelector('#confirmOk');
  check((await textOf('.confirm-msg')).indexOf('특별 행사') >= 0, '종류 삭제 확인 모달');
  await click('#confirmOk');
  await wait(() => Array.isArray(window.__db.together_events._types) && window.__db.together_events._types.length === 3);
  check(await page.evaluate((id) => !!document.getElementById('evTypesModal') && document.querySelectorAll('#evTypesBody .ev-type-row').length === 3 && !window.__db.together_events._types.some((t) => t.id === id), newTypeId), '종류 삭제 → _types 3종 · 종류 설정 모달 유지');
  await click('.modal-x');
  await page.waitForFunction(() => !document.getElementById('modalRoot').innerHTML);
  check(await page.evaluate((id) => { const c = document.getElementById('ev-card-' + id); return c.textContent.indexOf('순천교회') >= 0 || c.querySelector('.ev-card-detail').hidden; }, evIdY), '종류 관리 후 일정 목록 정상 유지');
  await page.evaluate(() => { const t = document.getElementById('toastRoot'); if (t) t.innerHTML = ''; });

  /* ---------- 4. 임원 미션: 조각말씀·맥체인·감사일기·기도 타이머 ---------- */
  console.log('\n[4] 임원 미션');
  await click('.bnav-btn[data-tab="mission"]');
  // 설정 탭: 규칙(오너 전용) + 참여자 지정(오너·관리자)
  await click('[data-view="config"]');
  const kimKeyStr = await page.evaluate(() => TG.ukey('kim'));
  check(await exists('#participantsCard') && await exists('#partSaveBtn'), '미션 설정에 참여자 지정 카드·저장 버튼');
  check(await page.evaluate((k) => { const c = document.querySelector('#app #part_' + k); return !!c && c.checked === true; }, kimKeyStr), '기본 참여자(임원) 체크 상태');
  // 참여자에서 빼고 저장 → 임원 계정 내 미션에 안내 배너
  await page.evaluate((k) => { document.querySelector('#app #part_' + k).checked = false; }, kimKeyStr);
  await click('#partSaveBtn');
  await wait((k) => TG.data.together_mission_config && TG.data.together_mission_config.participants && TG.data.together_mission_config.participants[k] === false, kimKeyStr);
  check(true, '참여자 체크 해제 저장 → participants[kim]=false');
  await page.evaluate(() => TG.auth.logout()); await page.waitForSelector('.gate-card', { visible: true });
  await setVal('#loginId', 'kim'); await setVal('#loginPw', 'abcd'); await click('#btnLogin');
  await page.waitForSelector('#appShell', { visible: true, timeout: 8000 });
  await click('.bnav-btn[data-tab="mission"]');
  await page.waitForSelector('#notParticipantNote', { timeout: 6000 });
  check((await textOf('#notParticipantNote')).indexOf('현재 미션 참여 대상이 아닙니다') >= 0, '비참여자 내 미션 안내 배너');
  check(await page.evaluate(() => !document.querySelector('#participantOverview')), '내 미션 탭에는 전체 참가자 현황 없음');
  await click('#pieceCard');
  await page.waitForSelector('#sheetBody', { timeout: 6000 });
  check((await textOf('#sheetBody')).indexOf('전체 참가자 조각말씀 모아보기') >= 0, '비참여자도 조각말씀 모아보기 열람');
  await click('#sheetCloseBtn');
  await wait(() => !document.getElementById('missionSheet'));
  await click('[data-view="all"]');
  await page.waitForSelector('#totalFineCard');
  check(await page.evaluate(() => !document.querySelector('#participantOverview')), '비참여자 전체 현황 탭에도 중복 참가자 현황표 없음');
  await click('[data-view="mine"]');
  await page.waitForSelector('#notParticipantNote');
  await page.evaluate(() => TG.auth.logout()); await page.waitForSelector('.gate-card', { visible: true });
  await setVal('#loginId', 'choe'); await setVal('#loginPw', '1234'); await click('#btnLogin');
  await page.waitForSelector('#appShell', { visible: true, timeout: 8000 });
  await click('.bnav-btn[data-tab="mission"]');
  await click('[data-view="config"]');
  await page.evaluate((k) => { document.querySelector('#app #part_' + k).checked = true; }, kimKeyStr);
  await click('#partSaveBtn');
  await wait((k) => TG.data.together_mission_config.participants[k] === true, kimKeyStr);
  check(true, '참여자 다시 체크 저장 → participants[kim]=true');
  await setVal('#cfgStart', '2026-12-15'); await setVal('#cfgLink', 'https://example.com/piece');
  await click('#cfgSaveBtn');
  await wait(() => TG.missions.cfg().startDate === '2026-12-15');
  check(await page.evaluate((k) => TG.data.together_mission_config.participants[k] === true, kimKeyStr), '오너 규칙 저장 후에도 참여자 명단 보존');
  check(true, '미션 설정 저장(기준일 2026-12-15)');
  await sleep(2700);
  await shot('09-config');
  await click('[data-view="mine"]');
  // 1223-06: 내 미션 첫 화면 = 진행률 카드 + 4개 컴팩트 요약 카드만 (긴 달력·타이머·입력폼 없음)
  await page.waitForSelector('#missionSums .mission-sum');
  check(await page.evaluate(() => document.querySelectorAll('#missionSums .mission-sum').length === 4 && !!document.getElementById('missionProgress')), '내 미션 첫 화면: 진행률 + 4개 미션 요약 카드');
  check(await page.evaluate(() => !document.querySelector('#app #prTimer') && !document.querySelector('#app #pieceText') && !document.querySelector('#app #thanksText') && !document.querySelector('#app .calendar') && !document.querySelector('#app .mc-read')), '내 미션 첫 화면에 긴 달력·타이머·입력폼 없음');
  check(await page.evaluate(() => document.querySelector('#app .prog-chip') === null), '진행률 카드에 중복 미션 칩 없음');
  check(await page.evaluate(() => Array.from(document.querySelectorAll('#missionSums .mission-sum')).map(c => c.getAttribute('data-k')).join(',') === 'mcheyne,prayer,piece,thanks'), '요약 카드 순서 ①성경 ②기도 ③조각말씀 ④감사일기');
  check(await page.evaluate(() => { const cards = Array.from(document.querySelectorAll('#missionSums .mission-sum')); const sf = document.getElementById('myFineSummaryCard'), pr = document.getElementById('missionProgress'); return cards.length === 4 && !!sf && !!pr && sf.getBoundingClientRect().top >= 0 && pr.getBoundingClientRect().bottom <= window.innerHeight; }), '390×844 첫 화면에 연간 벌금 요약·진행률 카드가 스크롤 없이 들어옴 (아래 4개 미션 카드는 스크롤)');
  check((await textOf('#mcheyneCard')).indexOf('/4') >= 0 && (await textOf('#pieceCard')).indexOf('오늘') >= 0 && (await textOf('#pieceCard')).indexOf('이번 주') >= 0, '요약 카드 부제(맥체인 2/4·조각말씀 오늘/이번 주 글 수)');
  // 1223-14: 내 미션 맨 위 — 연간 벌금 요약 카드 + 정산 입력 버튼
  const myFine0 = await page.evaluate(() => {
    const card = document.getElementById('myFineSummaryCard'), prog = document.getElementById('missionProgress');
    const y = TG.missions.fineYear();
    const sm = TG.missions.fineYearSummary(y, TG.auth.me().key);
    return { exists: !!card, above: !!card && !!prog && card.getBoundingClientRect().top < prog.getBoundingClientRect().top,
      txt: card ? card.textContent.replace(/\s+/g, ' ').trim() : '',
      all: (document.getElementById('myFineAllTotal') || {}).textContent, mine: (document.getElementById('myFineMine') || {}).textContent,
      settled: (document.getElementById('myFineSettled') || {}).textContent, remain: (document.getElementById('myFineRemain') || {}).textContent,
      year: y, wantAll: TG.won(sm.allFine), wantMine: TG.won(sm.myFine), wantRemain: TG.won(sm.remaining),
      btn: !!document.getElementById('myFineSettleBtn') && document.getElementById('myFineSettleBtn').textContent.indexOf('정산 입력') >= 0,
      nav: !!document.getElementById('myFineYearPrev') && !!document.getElementById('myFineYearNext') };
  });
  results.myFine0 = myFine0;
  check(myFine0.exists && myFine0.above && myFine0.btn && myFine0.nav, '내 미션 맨 위: 연간 벌금 요약 카드(#myFineSummaryCard)가 진행률 카드 위 · 정산 입력 버튼 · 연도 ◀▶');
  check(['전체 누적 벌금', '내 벌금', '정산 완료', '미정산분'].every(t => myFine0.txt.indexOf(t) >= 0) && myFine0.all === myFine0.wantAll && myFine0.mine === myFine0.wantMine && myFine0.settled === '0원' && myFine0.remain === myFine0.wantMine, '연간 벌금 요약 4칸 값: 전체 ' + myFine0.all + ' · 내 벌금 ' + myFine0.mine + ' · 정산 완료 ' + myFine0.settled + ' · 미정산분 ' + myFine0.remain);

  // 조각말씀: 요약 카드 → 팝업 시트에서 작성 · dirty 가드 · 뒤로가기
  await click('#pieceCard');
  await page.waitForSelector('#missionSheet #pieceText', { timeout: 6000 });
  check(await page.evaluate(() => TG.missions.sheetKey === 'piece' && !!history.state && history.state.tgModal === 'mission:piece' && document.body.classList.contains('sheet-open')), '조각말씀 카드 → 팝업 시트 열림 + history.pushState');
  check(await page.evaluate(() => document.getElementById('missionSheet').classList.contains('modal-enter') && document.querySelector('.sheet-box').classList.contains('modal-enter')), '팝업 등장 .modal-enter 애니메이션');
  await shot('06d-mission-popup-piece-form');
  // 1223-07: 링크 입력 → 제목 자동 조회
  await page.evaluate(() => { window.__extMock = { 'noembed.com': { title: '새벽 묵상 영상' } }; });
  await setVal('#pieceLink', 'https://example.com/sermon');
  await page.waitForFunction(() => document.getElementById('pieceLinkTitle').value === '새벽 묵상 영상', { timeout: 6000 });
  check((await textOf('#pieceLinkPreview')).indexOf('새벽 묵상 영상') >= 0, '링크 입력 → 제목 자동 조회·미리보기 칩');
  check((await page.$eval('#pieceLinkTitle', (e) => e.value)) === '새벽 묵상 영상', 'linkTitle 입력칸 자동 채움');
  await setVal('#pieceText', '오늘의 조각말씀 묵상: 주와 함께 걷는 한 걸음.');
  check(await page.evaluate(() => TG.missions.sheetDirty() === true), '작성 중 → dirty 감지');
  await page.evaluate(() => history.back());
  await page.waitForSelector('#sheetConfirm', { visible: true, timeout: 4000 });
  check(await page.evaluate(() => document.getElementById('sheetConfirm').textContent.indexOf('작성 중인 내용을 닫을까요?') >= 0 && TG.missions.sheetKey === 'piece' && !!document.getElementById('missionSheet')), '뒤로가기(작성 중) → “작성 중인 내용을 닫을까요?” 확인창 · 팝업 유지');
  await click('#sheetStayBtn');
  await wait(() => document.getElementById('sheetConfirm').hidden === true);
  check(await page.evaluate(() => TG.missions.sheetKey === 'piece' && document.getElementById('pieceText').value === '오늘의 조각말씀 묵상: 주와 함께 걷는 한 걸음.'), '계속 작성 → 입력 내용 보존 · 팝업 유지');
  await click('#pieceSaveBtn');
  await wait(() => document.getElementById('pieceCard').textContent.indexOf('완료 ✓') >= 0);
  check(true, '조각말씀 묵상 등록 → 요약 카드 완료 ✓');
  check(await page.evaluate(() => Object.values(TG.data.together_mission_piece).some((r) => r.text.indexOf('주와 함께 걷는 한 걸음') >= 0 && r.linkTitle === '새벽 묵상 영상')), '조각말씀 저장 시 linkTitle 함께 저장');
  check(await exists('#allPieceList'), '조각말씀 팝업 안 전체 모아보기');
  check((await textOf('#allPieceList')).indexOf('새벽 묵상 영상') >= 0 && (await textOf('#allPieceList')).indexOf('🔗') >= 0, '모아보기 링크 = 🔗 자동 제목');
  // 1223-11: 조각말씀 모아보기 — 링크 맨 위 → 묵상 내용 아래 + 큰 글씨
  const pieceOrder = await page.evaluate(() => { const es = Array.from(document.querySelectorAll('#allPieceList .entry-piece')); const e = es.find(x => x.textContent.indexOf('주와 함께 걷는 한 걸음') >= 0); if (!e) return null; const link = e.querySelector('.entry-link-row .piece-link'); const body = e.querySelector('.piece-body'); if (!link || !body) return null; const rl = link.getBoundingClientRect(), rb = body.getBoundingClientRect(); const cs = getComputedStyle(body); return { linkTop: rl.top < rb.top, linkFirst: e.querySelector('.entry-link-row') === e.children[1], fs: cs.fontSize, lh: parseFloat(cs.lineHeight), linkText: link.textContent.trim() }; });
  results.pieceOrder = pieceOrder;
  check(!!pieceOrder && pieceOrder.linkTop && pieceOrder.linkFirst && pieceOrder.linkText.indexOf('새벽 묵상 영상') >= 0, '조각말씀 모아보기: 링크가 메타 줄 바로 아래·묵상 내용 위 (' + (pieceOrder ? pieceOrder.linkText : '') + ')');
  check(!!pieceOrder && parseFloat(pieceOrder.fs) >= 15.5 && pieceOrder.lh >= 24, '조각말씀 묵상 내용 글씨 확대 (' + (pieceOrder ? pieceOrder.fs + ' / line-height ' + pieceOrder.lh + 'px' : '') + ')');
  await page.evaluate(() => { const es = Array.from(document.querySelectorAll('#allPieceList .entry-piece')); const e = es.find(x => x.textContent.indexOf('주와 함께 걷는 한 걸음') >= 0); if (e && e.scrollIntoView) e.scrollIntoView({ block: 'center' }); });
  await sleep(250);
  await shot('06d-mission-popup-piece');
  // 모아보기 검색 0건·포커스 유지·필터 초기화
  check(await exists('#allPieceFilter') && await exists('#allPieceWho') && await exists('#allPieceQ'), '모아보기 필터 바(작성자 select·단어 검색)');
  await page.click('#allPieceQ');
  await page.type('#allPieceQ', '절대없는단어zzz');
  await page.waitForFunction(() => document.getElementById('allPieceList').textContent.indexOf('조건에 맞는 글이 없습니다') >= 0, { timeout: 4000 });
  check(await page.evaluate(() => document.activeElement && document.activeElement.id === 'allPieceQ' && !!document.querySelector('#allPieceQ')), '단어 검색 0건 안내 · 입력칸 포커스 유지(부분 갱신)');
  check(await exists('#allResetPiece'), '0건 → 필터 초기화 버튼');
  await click('#allResetPiece');
  await wait(() => document.getElementById('allPieceList').textContent.indexOf('오늘의 조각말씀 묵상') >= 0);
  check(true, '필터 초기화 → 전체 목록 복귀');
  await click('#sheetCloseBtn');
  await wait(() => !document.getElementById('missionSheet'));
  check(await page.evaluate(() => TG.missions.sheetKey === null && !document.body.classList.contains('sheet-open')), '✕ 닫기(비작성) → 확인 없이 부드럽게 퇴장');
  await sleep(200);

  // 맥체인: 요약 카드 → 팝업에서 날짜·4본문 체크·달력
  await click('#mcheyneCard');
  await page.waitForSelector('#missionSheet #mcDateInput', { timeout: 6000 });
  // 1223-07: 풀 구절 한 줄만(중복 약어 제거) + 전체 체크/해제
  check(await page.evaluate(() => document.querySelectorAll('.mc-read').length === 4 && document.querySelectorAll('.mc-read .mc-abbr').length === 0 && document.querySelectorAll('.mc-read .mc-full').length === 4), '맥체인 4본문 = 풀 구절 한 줄만(중복 약어 줄 없음)');
  check(await page.evaluate(() => TG.missions.refLabel('요한복음 13') === '요한복음 13장' && TG.missions.refLabel('역대하 27-28') === '역대하 27–28장' && TG.missions.refLabel('시편 1-2') === '시편 1–2장' && TG.missions.refLabel('이사야 9:8-21, 10:1-4') === '이사야 9:8–21, 10:1–4'), '맥체인 장 표시 헬퍼: 요한복음 13장 · 역대하 27–28장 · 시편 1–2장 (절 범위 유지)');
  const mcFullsNow = await page.evaluate(() => Array.from(document.querySelectorAll('.mc-read .mc-full')).map((e) => e.textContent));
  const mcFullsExp = await page.evaluate(() => TG.missions.refsOf(TG.today()).map((r) => TG.missions.refLabel(r)));
  check(JSON.stringify(mcFullsNow) === JSON.stringify(mcFullsExp) && mcFullsNow.every((t) => /장$/.test(t) || /\d+:\d+/.test(t)), '맥체인 본문 목록에 장 표시 (' + mcFullsNow.join(' · ') + ')');
  check((await textOf('.mc-read[data-idx="0"]')).trim().length > 1 && (await textOf('#mcCheckAllBtn')).indexOf('전체 체크') >= 0, '성경읽기 전체 체크 버튼 표시');
  // 1223-08: 성경 1독 달성 원형 그래프(도넛) + 남은 장수
  check(await page.evaluate(() => !!document.getElementById('mcDonutCard') && !!document.getElementById('mcDonutFill') && !!document.getElementById('mcDonutPct') && !!document.getElementById('mcDonutRead') && !!document.getElementById('mcDonutRemain') && !!document.getElementById('mcDonutDays')), '맥체인 팝업 상단 성경 1독 도넛 그래프·남은 장수 카드');
  const donutBefore = await page.evaluate(() => {
    const f = document.getElementById('mcDonutFill');
    return { pct: document.getElementById('mcDonutPct').textContent, read: document.getElementById('mcDonutRead').textContent, remain: document.getElementById('mcDonutRemain').textContent, days: document.getElementById('mcDonutDays').textContent, dash: f.getAttribute('stroke-dasharray'), off: f.getAttribute('stroke-dashoffset') };
  });
  results.donutBefore = donutBefore;
  check(/^\d+(\.\d)?%$/.test(donutBefore.pct) && donutBefore.read.indexOf(' / 1,189장') >= 0 && /^[\d,]+장$/.test(donutBefore.remain) && /^\d+ \/ 365일$/.test(donutBefore.days) && parseFloat(donutBefore.dash) > 0 && parseFloat(donutBefore.off) >= 0, '도넛: 달성률·읽은 장수 / 1,189장·남은 장수·완료 일수 / 365일 (' + JSON.stringify(donutBefore) + ')');
  check(await page.evaluate(() => !!document.getElementById('mcChk0') && !!document.getElementById('mcOpen0') && document.querySelectorAll('.mc-read-row').length === 4), '본문 줄: 왼쪽 ✓ 체크 버튼 + 본문 영역 📖 열기 버튼');
  await shot('06b-mission-popup-bible');
  // 1223-10/11: 구절 텍스트 탭 = 체크 토글(본문 팝업 안 열림) · 📖 말씀 버튼 = 본문 팝업(체크 상태 유지)
  const mcBeforeTap = await page.evaluate(() => TG.missions.mcheyneState(TG.auth.me().key, TG.today())[0]);
  check(await page.evaluate(() => { const r = document.querySelector('.mc-read-row[data-idx="0"]'); const b = r && r.querySelector('.mc-read-btn'); return !!r && !!r.querySelector('.mc-chk-btn .mc-full') && !!b && b.textContent.indexOf('말씀') >= 0 && (b.getAttribute('onclick') || '').indexOf('stopPropagation') >= 0; }), '맥체인 줄: 본문 영역(체크박스+텍스트) · 오른쪽 📖 말씀 버튼 분리(stopPropagation)');
  await page.evaluate(() => document.querySelector('.mc-read-row[data-idx="0"] .mc-chk-btn .mc-full').click());
  await wait((st) => TG.missions.mcheyneState(TG.auth.me().key, TG.today())[0] === !st, mcBeforeTap);
  check(await page.evaluate(() => !TG.bible.isOpen() && !document.getElementById('bibleViewer')), '구절 텍스트 탭 = 읽음 체크 토글 · 본문 팝업 안 열림');
  await page.evaluate(() => document.querySelector('.mc-read-row[data-idx="0"] .mc-chk-btn .mc-full').click());
  await wait((st) => TG.missions.mcheyneState(TG.auth.me().key, TG.today())[0] === st, mcBeforeTap);
  check(true, '구절 텍스트 다시 탭 = 체크 원복');
  await click('#mcOpen0');
  await page.waitForSelector('#bibleViewer #bibleBody .bible-v', { timeout: 8000 });
  check(await page.evaluate((st) => TG.bible.isOpen() && TG.missions.mcheyneState(TG.auth.me().key, TG.today())[0] === st, mcBeforeTap), '📖 말씀 버튼 탭 = 개역한글 본문 팝업 열림 · 체크 상태 유지');
  await page.evaluate(() => history.back());
  await wait(() => !document.getElementById('bibleViewer'));
  await sleep(150);
  await click('#mcCheckAllBtn');
  await wait(() => document.querySelectorAll('.mc-read.done').length === 4);
  check((await textOf('#mcCheckAllBtn')).indexOf('전체 해제') >= 0, '전체 체크 → 4본문 완료·버튼 전체 해제 전환');
  check(await page.evaluate(() => { const d = TG.data.together_mission_mcheyne[TG.auth.me().key][TG.today()] || {}; return [0, 1, 2, 3].every((i) => d[i] === true) && !!d._meta && Object.keys(d._meta).length === 4; }), '전체 체크 → DB 4본문 반영(+완료시각 메타)');
  check((await textOf('#mcDonutRead')) !== donutBefore.read && (await textOf('#mcDonutPct')) !== donutBefore.pct, '전체 체크 → 도넛 읽은 장수·달성률 증가 (' + donutBefore.read + ' → ' + (await textOf('#mcDonutRead')) + ')');
  await click('#mcCheckAllBtn');
  await wait(() => document.querySelectorAll('.mc-read.done').length === 0);
  check(await page.evaluate(() => !TG.data.together_mission_mcheyne[TG.auth.me().key][TG.today()]), '전체 해제 → DB 날짜 노드 삭제');
  check((await textOf('#mcDonutRead')) === donutBefore.read, '전체 해제 → 도넛 읽은 장수 복귀');
  for (const i of [0, 1, 2, 3]) { await click('.mc-chk-btn[data-idx="' + i + '"]'); await wait((idx) => document.querySelector('.mc-read[data-idx="' + idx + '"]').classList.contains('done'), i); }
  check(await page.evaluate(() => document.querySelectorAll('.mc-read.done').length === 4), '맥체인 4본문 모두 체크 → 4/4');
  check((await textOf('#mcheyneCard')).indexOf('완료 ✓') >= 0, '맥체인 오늘 성공 표시(요약 카드)');

  // 1223-08: 구절 영역 탭 → 개역한글 본문 팝업(시트) · 글자 크기 · 하단 읽음 체크 · 뒤로가기
  await click('#mcOpen0');
  await page.waitForSelector('#bibleViewer #bibleBody .bible-v', { timeout: 8000 });
  check(await exists('#bibleViewer') && await page.evaluate(() => TG.bible.isOpen() && history.state && history.state.tgModal === 'bible'), '구절 탭 → 개역한글 본문 팝업 열림 + history.pushState(bible)');
  check(await page.evaluate(() => {
    const ref = TG.missions.refsOf(TG.today())[0];
    const p = TG.bible.parseRef(ref);
    const bk = TG.bible._bookCache[p.bookIndex];
    const firstEl = document.querySelector('#bibleBody .bible-v');
    if (!bk || !firstEl || !p) return false;
    const sg = p.segments[0]; const vn = sg.from || 1;
    const text = bk.chapters[sg.ch - 1][vn - 1];
    const vt = firstEl.querySelector('.bible-vtext').textContent;
    return document.getElementById('bibleTitle').textContent.indexOf(p.title) >= 0 && firstEl.getAttribute('data-v') === String(vn) && vt === text && document.querySelectorAll('#bibleBody .bible-v').length >= 10;
  }), '본문 팝업: 제목·실제 개역한글 구절 표시 (책·장·절)');
  const bTitle = await textOf('#bibleTitle');
  const bvCount = await page.evaluate(() => document.querySelectorAll('#bibleBody .bible-v').length);
  results.bibleViewer = { title: bTitle, verses: bvCount };
  const fsBefore = await page.$eval('#bibleBody', (e) => parseFloat(getComputedStyle(e).fontSize));
  await click('#bibleFontUp'); await sleep(80);
  const fsUp = await page.$eval('#bibleBody', (e) => parseFloat(getComputedStyle(e).fontSize));
  await click('#bibleFontDown'); await sleep(80);
  const fsDown = await page.$eval('#bibleBody', (e) => parseFloat(getComputedStyle(e).fontSize));
  check(fsUp === fsBefore + 1 && fsDown === fsBefore, 'A+/A- 글자 크기 조절 (' + fsBefore + '→' + fsUp + '→' + fsDown + ')');
  const chkState0 = await page.evaluate(() => TG.missions.mcheyneState(TG.auth.me().key, TG.today())[0]);
  check((await textOf('#bibleCheckBtn')).indexOf(chkState0 ? '읽음 완료 ✓' : '이 구절 읽음 체크') >= 0, '하단 읽음 체크 버튼 상태 표시');
  // 1223-10 → 1225-83: 구절 탭 → (개역한글) 문구 없이 "책장:절\n본문" 복사 + 하이라이트 + 토스트
  const copyProbe = await page.evaluate(async () => {
    window.__copied = null;
    try { Object.defineProperty(navigator, 'clipboard', { value: { writeText: (t) => { window.__copied = t; return Promise.resolve(); } }, configurable: true }); } catch (e) {}
    const el = document.querySelector('#bibleBody .bible-v');
    const vt = el.querySelector('.bible-vtext').textContent.trim();
    const label = TG.bible.verseRefLabel(Number(el.getAttribute('data-ch')), Number(el.getAttribute('data-v')));
    el.click();
    await new Promise((r) => setTimeout(r, 150));
    return { copied: window.__copied, vt, label, cls: el.classList.contains('copied'), toast: document.getElementById('toastRoot').textContent };
  });
  results.copyProbe = { label: copyProbe.label, copiedHead: String(copyProbe.copied || '').slice(0, 40) };
  check(!!copyProbe.copied && copyProbe.copied.indexOf('개역한글') < 0, '구절 탭 복사문에 (개역한글) 문구 없음');
  check(copyProbe.copied === copyProbe.label + '\n' + copyProbe.vt && /^\S+\d+:\d+\n/.test(copyProbe.copied || ''), '구절 탭 → "책장:절\n본문" 형식으로 복사 (' + String(copyProbe.copied || '').slice(0, 24) + '…)');
  check(copyProbe.cls && copyProbe.toast.indexOf('복사했어요: ' + copyProbe.label) >= 0, '구절 탭 → 복사 하이라이트(.copied) + 토스트');
  await overflow('성경 본문 팝업(390)');
  // 1223-10: 읽음 완료(true)로 전환하면 본문 팝업이 자동으로 닫히고 맥체인 팝업으로 복귀
  if (chkState0) {
    await click('#bibleCheckBtn');
    await wait((st) => TG.missions.mcheyneState(TG.auth.me().key, TG.today())[0] === !st, chkState0);
    check(await page.evaluate(() => TG.bible.isOpen() && document.getElementById('bibleCheckBtn').textContent.indexOf('이 구절 읽음 체크') >= 0), '읽음 해제 → 본문 팝업 유지·라벨 전환');
    await shot('06e-bible-viewer');
    await click('#bibleCheckBtn');
  } else {
    await shot('06e-bible-viewer');
    await click('#bibleCheckBtn');
  }
  await wait(() => !TG.bible.isOpen() && !document.getElementById('bibleViewer'), null, 5000);
  check(await page.evaluate(() => TG.missions.mcheyneState(TG.auth.me().key, TG.today())[0] === true), '하단 읽음 체크 버튼 → 읽음 완료(true) 체크');
  check(await page.evaluate(() => !TG.bible.isOpen() && !document.getElementById('bibleViewer')), '읽음 완료 전환 → 본문 팝업 자동 닫힘');
  check(await page.evaluate(() => TG.missions.sheetKey === 'mcheyne' && !!document.getElementById('missionSheet') && history.state && history.state.tgModal === 'mission:mcheyne'), '자동 닫힘 후 맥체인 팝업·히스토리 유지');
  await sleep(150);
  // 다시 열어 뒤로가기 → 본문 팝업만 닫힘 (1223-08 유지)
  await click('#mcOpen0');
  await page.waitForSelector('#bibleViewer #bibleBody .bible-v', { timeout: 8000 });
  await page.evaluate(() => history.back());
  await wait(() => !document.getElementById('bibleViewer'));
  check(await page.evaluate(() => !TG.bible.isOpen() && TG.missions.sheetKey === 'mcheyne' && !!document.getElementById('missionSheet')), '본문 팝업에서 뒤로가기 → 본문 팝업만 닫히고 맥체인 팝업 유지');
  check(await page.evaluate(() => history.state && history.state.tgModal === 'mission:mcheyne'), '뒤로가기 후 히스토리 상태 = 맥체인 팝업');
  // 1223-08: 지난 날짜 체크 → 진도 반영 · 지각 배지 · 토스트 (벌금 유지)
  await click('#mcPrev'); await wait((t) => document.getElementById('mcDateInput').value < t, todayStr);
  check(await exists('#mcLateNote'), '지난 날짜 선택 → 자정 마감 안내 표시');
  await click('.mc-chk-btn[data-idx="0"]');
  await wait(() => !!document.querySelector('.mc-read-row[data-idx="0"] .late-badge'));
  check((await textOf('#toastRoot')).indexOf('자정 이후 지각 체크') >= 0, '지난 날짜 체크 → 지각 체크 토스트');
  check(await page.evaluate(() => { const d = document.getElementById('mcDateInput').value; return TG.missions.mcheyneSlotInfo(TG.auth.me().key, d, 0).late === true && TG.missions.isLateFor('mcheyne', d) === true; }), '지난 날짜 체크 → late:true 저장·주황 지각 배지');
  await click('.mc-chk-btn[data-idx="0"]');
  await wait(() => !document.querySelector('.mc-read-row[data-idx="0"] .late-badge'));
  await click('#mcToday'); await wait((t) => document.getElementById('mcDateInput').value === t, todayStr);
  check(await page.evaluate(() => !document.querySelector('.calendar')), '맥체인 달력 지연 렌더(팝업 열 때 미생성)');
  await click('#mcCalBtn');
  await page.waitForSelector('.calendar .cal-cell');
  check(await page.evaluate(() => document.querySelectorAll('.calendar .cal-cell.done').length >= 1), '맥체인 월별 달력 · 완료일 표시');
  await click('#mcPrev'); await wait((t) => document.querySelector('#mcDateInput').value < t, todayStr);
  await click('#mcToday'); await wait((t) => document.querySelector('#mcDateInput').value === t, todayStr);
  check(true, '맥체인 날짜 이전/오늘 이동');
  await page.evaluate(() => history.back());
  await wait(() => !document.getElementById('missionSheet'));
  check(await page.evaluate(() => TG.missions.sheetKey === null), '뒤로가기(비작성) → 확인 없이 즉시 팝업 닫힘');
  await sleep(200);

  // 감사일기: 요약 카드 → 팝업에서 작성
  await click('#thanksCard');
  await page.waitForSelector('#missionSheet #thanksTitle', { timeout: 6000 });
  await setVal('#thanksTitle', '오늘의 감사'); await setVal('#thanksText', '함께 기도할 수 있어 감사합니다.');
  await click('#thanksSaveBtn');
  await wait(() => document.getElementById('thanksCard').textContent.indexOf('완료 ✓') >= 0);
  check((await textOf('#allThanksList')).indexOf('오늘의 감사') >= 0, '감사일기 등록 → 오늘 완료 · 팝업 모아보기 반영');
  await click('#sheetCloseBtn');
  await wait(() => !document.getElementById('missionSheet'));
  await sleep(200);
  // 타이머 시작 전: vibrate·AudioContext·Notification 스텁
  await page.evaluate(() => {
    window.__vib = [];
    Object.defineProperty(navigator, 'vibrate', { value: (p) => { window.__vib.push(p); return true; }, configurable: true });
    window.__audio = { resumeCount: 0, osc: 0, state: 'suspended', currentTime: 0, destination: {} };
    window.__audio.resume = function () { this.resumeCount++; this.state = 'running'; return Promise.resolve(); };
    window.__audio.createBuffer = function () { return {}; };
    window.__audio.createBufferSource = function () { return { buffer: null, connect() {}, start() {} }; };
    window.__audio.createOscillator = function () { window.__audio.osc++; return { type: '', frequency: { value: 0 }, connect() {}, start() {}, stop() {} }; };
    window.__audio.createGain = function () { return { gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {} }; };
    window.AudioContext = function () { return window.__audio; };
    TG.missions._audioCtx = null;
    window.__notifs = [];
    window.Notification = function (t, o) { window.__notifs.push({ title: t, opts: o }); };
    window.Notification.permission = 'granted';
    window.Notification.requestPermission = () => Promise.resolve('granted');
  });
  // 기도 10분 타이머: 요약 카드 → 팝업에서 시작
  await click('#prayerCard');
  await page.waitForSelector('#missionSheet #prStartBtn', { timeout: 6000 });
  check(await exists('#prayerYearCard') && (await textOf('#prayerYearCard')).indexOf(await page.evaluate(() => TG.today().slice(0, 4)) + '년 기도 누적') >= 0, '기도 타이머 팝업: YYYY년 기도 누적 카드');
  check((await textOf('#prayerYearCount')) === '0회' && (await textOf('#prayerYearTime')) === '0분', '기도 연간 누적 초기 0회 · 0분');
  await shot('06c-mission-popup-prayer');
  await click('#prStartBtn');
  await sleep(300);
  check(await page.evaluate(() => window.__audio.resumeCount >= 1 && window.__audio.state === 'running'), '타이머 시작 → AudioContext unlock(resume)');
  await sleep(1200);
  const t1 = await textOf('#prTimer');
  check(/^09:5\d$/.test(t1), '기도 타이머 시작 → 카운트다운 (' + t1 + ')');
  await click('#prPauseBtn');
  const st1 = await page.evaluate(() => { const k = Object.keys(localStorage).find((x) => x.indexOf('together_timer_') === 0); return JSON.parse(localStorage.getItem(k)); });
  check(st1 && st1.running === false && st1.remain > 500000 && st1.remain <= 600000, '일시정지 → 남은 시간 보존');
  await click('#prStartBtn');
  await sleep(400);
  const st2 = await page.evaluate(() => { const k = Object.keys(localStorage).find((x) => x.indexOf('together_timer_') === 0); return JSON.parse(localStorage.getItem(k)); });
  check(st2 && st2.running === true && st2.endAt > Date.now() + 500000, '계속 → 종료 시각(endAt) 재계산');
  // 팝업을 닫아도 타이머는 계속 · 요약 카드에 남은 시간이 실시간으로 줄어든다
  await click('#sheetCloseBtn');
  await wait(() => !document.getElementById('missionSheet'));
  await sleep(200);
  check(await exists('#missionPrayerTime'), '기도 팝업 닫힘 → 요약 카드에 남은 시간 배지');
  const badge1 = await textOf('#missionPrayerTime');
  await sleep(1300);
  const badge2 = await textOf('#missionPrayerTime');
  check(/^\d\d:\d\d$/.test(badge2) && badge2 !== badge1, '팝업 닫힌 상태 카드 남은 시간 실시간 감소 (' + badge1 + ' → ' + badge2 + ')');
  // 600초 완료 시뮬레이션(팝업 닫힌 상태): 종료 시각을 과거로 → 강한 진동·알람음·완료 알람 모달
  await page.evaluate(() => { const k = Object.keys(localStorage).find((x) => x.indexOf('together_timer_') === 0); const s = JSON.parse(localStorage.getItem(k)); s.endAt = Date.now() - 300; localStorage.setItem(k, JSON.stringify(s)); });
  await page.waitForFunction(() => !!document.getElementById('prayerAlarm'), { timeout: 8000 });
  check(true, '팝업 닫힌 상태에서 600초 완료 → 완료 알람 모달');
  check(await page.evaluate(() => TG.missions.sheetKey === null), '완료 알림 시 팝업은 닫힌 채 유지');
  check(await page.evaluate(() => Object.keys(((TG.data.together_mission_prayer || {})[TG.auth.me().key] || {})[TG.today()] || {}).length === 1), '기도 완료 기록이 DB 경로에 저장');
  check(await exists('.toast'), '완료 축하 토스트 표시');
  // 완료 알람: 강한 반복 진동 + 반복 알람음 + 알람 모달 + 브라우저 알림
  await page.waitForSelector('#prayerAlarm #alarmStopBtn', { timeout: 6000 });
  check((await textOf('#prayerAlarm')).indexOf('기도 10분 완료!') >= 0, '완료 알람 모달(🙏 기도 10분 완료!)');
  check((await textOf('#prayerAlarm')).indexOf('알림 끄기') >= 0, '알람 모달에 알림 끄기 버튼');
  const alarmInfo = await page.evaluate(() => ({
    vib: window.__vib.slice(), osc: window.__audio.osc, active: TG.missions._alarm.active,
    notifs: window.__notifs.slice(),
    timers: !!TG.missions._alarm.vibTimer && !!TG.missions._alarm.soundTimer && !!TG.missions._alarm.stopTimer
  }));
  results.alarm = { vib: alarmInfo.vib[0], osc: alarmInfo.osc, notifs: alarmInfo.notifs.length };
  check(alarmInfo.vib.some((v) => JSON.stringify(v) === JSON.stringify([600, 150, 600, 150, 800, 200, 600, 150, 800])), '완료 즉시 강한 vibrate 패턴');
  check(alarmInfo.active && alarmInfo.timers, '반복 알람 활성(진동·알람음·안전상한 타이머)');
  check(alarmInfo.osc >= 5, '완료 알람음(5음 멜로디) 재생');
  check(alarmInfo.notifs.length >= 1 && alarmInfo.notifs[0].title.indexOf('기도 10분 완료') >= 0 && alarmInfo.notifs[0].opts.tag === 'together-prayer-done' && alarmInfo.notifs[0].opts.requireInteraction === true, '브라우저 알림(Notification) 표시');
  check(alarmInfo.notifs.length >= 1 && alarmInfo.notifs[0].opts.data && alarmInfo.notifs[0].opts.data.tab === 'mission' && alarmInfo.notifs[0].opts.data.subtab === 'mine' && alarmInfo.notifs[0].opts.data.open === 'prayer', '기도 완료 알림 data → 미션 탭 기도 팝업 딥링크');
  await shot('07-prayer-alarm');
  await page.evaluate(() => { window.__vib = []; });
  await click('#alarmStopBtn');
  await wait(() => !document.getElementById('modalRoot').innerHTML);
  const stopInfo = await page.evaluate(() => ({
    vib: window.__vib.slice(), active: TG.missions._alarm.active,
    timers: !!(TG.missions._alarm.vibTimer || TG.missions._alarm.soundTimer || TG.missions._alarm.stopTimer)
  }));
  check(stopInfo.vib.indexOf(0) >= 0, '알림 끄기 클릭 → navigator.vibrate(0)');
  check(!stopInfo.active && !stopInfo.timers, '알림 끄기 → 반복 타이머 정지');
  check(!(await exists('#prayerAlarm')), '알림 끄기 → 알람 모달 닫힘');
  check((await textOf('#prayerCard')).indexOf('완료') >= 0, '완료 후 요약 카드 갱신');
  await click('#prayerCard');
  await page.waitForSelector('#prTimer', { timeout: 6000 });
  check((await textOf('#sheetBody')).indexOf('오늘 완료 1회') >= 0, '기도 팝업 오늘 완료 1회 반영');
  check((await textOf('#prayerYearCount')) === '1회' && (await textOf('#prayerYearTime')) === '10분', '기도 완료 → 연간 누적 1회 · 10분 즉시 반영');
  // 1223-07: 기도 완료 기록 취소
  check(await exists('#prayerTodayLog .pr-cancel'), '기도 완료 목록 각 항목에 취소 버튼');
  await click('#prayerTodayLog .pr-cancel');
  await page.waitForSelector('#confirmOk', { timeout: 4000 });
  check((await textOf('.modal-box')).indexOf('이 기도 완료 기록을 취소할까요?') >= 0, '기도 완료 취소 확인 모달');
  await click('#confirmOk');
  await wait(() => document.getElementById('sheetBody').textContent.indexOf('오늘 완료 0회') >= 0);
  check(await page.evaluate(() => Object.keys(((TG.data.together_mission_prayer || {})[TG.auth.me().key] || {})[TG.today()] || {}).length === 0), '기도 완료 취소 → DB 기록 삭제·즉시 반영');
  check((await textOf('#prayerYearCount')) === '0회' && (await textOf('#prayerYearTime')) === '0분', '기도 완료 취소 → 연간 누적 0회 · 0분 즉시 반영');
  await click('#sheetCloseBtn');
  await wait(() => !document.getElementById('missionSheet'));
  await sleep(200);
  // 다른 참가자(김임원) 글 시드 → 팝업 전체 모아보기 확인
  await page.evaluate(async () => {
    const k = TG.ukey('kim');
    await TG.db.post('together_mission_piece', { userKey: k, date: TG.today(), text: '김임원의 조각말씀 묵상입니다.', link: 'https://example.com/kim', createdAt: Date.now() });
    await TG.db.post('together_mission_thanks', { userKey: k, date: TG.today(), title: '김임원의 감사', text: '함께할 수 있어 감사합니다.', createdAt: Date.now() });
    TG.missions.render(document.getElementById('app'));
  });
  // 화면 순서(1223-06): 진행률 → 성경 → 기도 → 조각말씀 → 감사일기 (전체 참가자 현황은 전체 현황 탭에만)
  const orderOk = await page.evaluate(() => {
    const ids = ['missionProgress', 'mcheyneCard', 'prayerCard', 'pieceCard', 'thanksCard'];
    const els = ids.map((id) => document.getElementById(id));
    if (els.some((e) => !e)) return false;
    const tops = els.map((e) => e.getBoundingClientRect().top + window.scrollY);
    return tops.every((t, i) => i === 0 || t > tops[i - 1]);
  });
  check(orderOk, '내 미션 화면 순서: 진행률→성경→기도→조각말씀→감사일기');
  check(await page.evaluate(() => !document.getElementById('participantOverview')), '내 미션 탭에 전체 참가자 현황 없음');
  // 진행률 분리: 오늘 미션(매일) / 이번 주 미션(주 1회, 월~일) · 중복 칩 제거
  const progInfo = await page.evaluate(() => {
    const t = document.getElementById('todayProgressGroup'), w = document.getElementById('weekProgressGroup');
    return {
      tText: t ? t.textContent.replace(/\s+/g, ' ').trim() : '',
      wText: w ? w.textContent.replace(/\s+/g, ' ').trim() : '',
      tChips: t ? t.querySelectorAll('.prog-chip').length : -1,
      wChips: w ? w.querySelectorAll('.prog-chip').length : -1,
      sums: Array.from(document.querySelectorAll('#missionSums .mission-sum')).map((c) => c.getAttribute('data-k'))
    };
  });
  results.prog = progInfo;
  check(progInfo.tText.indexOf('오늘 미션') >= 0 && progInfo.wText.indexOf('이번 주 미션') >= 0, '진행률 카드 오늘 미션 / 이번 주 미션 분리');
  check(progInfo.tChips === 0 && progInfo.wChips === 0, '진행률 카드에 중복 미션 칩 없음(중복 제거)');
  check(JSON.stringify(progInfo.sums) === JSON.stringify(['mcheyne', 'prayer', 'piece', 'thanks']), '4개 미션 요약 카드 순서(성경·기도·조각말씀·감사일기)');
  check(/\d+\/3/.test(progInfo.tText) && /\d+\/1/.test(progInfo.wText), '그룹별 완료 수 / 전체 수 진행률 표시');
  // 팝업 시트 안 전체 모아보기
  await click('#pieceCard');
  await page.waitForSelector('#allPieceList', { timeout: 6000 });
  check((await textOf('#allPieceList')).indexOf('김임원의 조각말씀 묵상입니다.') >= 0 && (await textOf('#allPieceList')).indexOf('김임원') >= 0, '조각말씀 전체 모아보기(작성자·본문)');
  check((await textOf('#allPieceList')).indexOf('https://example.com/kim') >= 0 || await page.evaluate(() => document.querySelector('#allPieceList').innerHTML.indexOf('https://example.com/kim') >= 0), '조각말씀 모아보기에 링크');
  // 작성자(이름) 필터 · linkTitle 검색
  const kimWho = await page.evaluate(() => TG.ukey('kim'));
  const whoOpts = await page.evaluate(() => Array.from(document.querySelectorAll('#allPieceWho option')).map((o) => o.value));
  check(whoOpts.indexOf('') >= 0 && whoOpts.indexOf(kimWho) >= 0, '작성자 필터 옵션: 전체 + 작성자(김임원)');
  await page.select('#allPieceWho', kimWho);
  await page.waitForFunction((k) => TG.missions.allFilter.piece.who === k, {}, kimWho);
  check((await textOf('#allPieceList')).indexOf('김임원의 조각말씀 묵상입니다.') >= 0 && (await textOf('#allPieceList')).indexOf('주와 함께 걷는 한 걸음') < 0, '작성자(이름) 필터 → 김임원 글만');
  await page.select('#allPieceWho', '');
  await page.waitForFunction(() => TG.missions.allFilter.piece.who === '');
  check((await textOf('#allPieceList')).indexOf('주와 함께 걷는 한 걸음') >= 0, '작성자 필터 전체 → 모든 글');
  await page.evaluate(() => TG.missions.setAllFilter('piece', 'q', '새벽 묵상 영상'));
  check((await textOf('#allPieceList')).indexOf('주와 함께 걷는 한 걸음') >= 0 && (await textOf('#allPieceList')).indexOf('김임원의 조각말씀') < 0, '단어 검색 — linkTitle(새벽 묵상 영상) 포함 매칭');
  await page.evaluate(() => TG.missions.resetAllFilter('piece'));
  await click('#sheetCloseBtn');
  await wait(() => !document.getElementById('missionSheet'));
  await sleep(200);
  await click('#thanksCard');
  await page.waitForSelector('#allThanksList', { timeout: 6000 });
  check((await textOf('#allThanksList')).indexOf('김임원의 감사') >= 0 && (await textOf('#allThanksList')).indexOf('김임원') >= 0, '감사일기 전체 모아보기(작성자·제목)');
  await click('#sheetCloseBtn');
  await wait(() => !document.getElementById('missionSheet'));
  await sleep(200);
  // 요약 카드 클릭 → 해당 미션 팝업 · 뒤로가기로 닫기
  await click('#prayerCard');
  await page.waitForSelector('#prTimer', { timeout: 6000 });
  check(await page.evaluate(() => TG.missions.sheetKey === 'prayer' && !!document.getElementById('missionSheet')), '요약 카드 클릭 → 해당 미션(기도) 팝업 열림');
  await page.evaluate(() => history.back());
  await wait(() => !document.getElementById('missionSheet'));
  check(await page.evaluate(() => TG.missions.sheetKey === null), '뒤로가기(비작성) → 팝업 닫힘');
  await sleep(700);
  await page.evaluate(() => window.scrollTo(0, 0));
  await sleep(200);
  await shot('06-mission-mine');
  // 전체 현황 · 벌금 (주 단위 월~일 정산 · 1223-07 단순화)
  await click('[data-view="all"]');
  await wait(() => !!document.getElementById('totalFine'));
  const periodTabs = await page.evaluate(() => Array.from(document.querySelectorAll('.m-period-seg .seg-btn')).map((b) => b.getAttribute('data-period') + ':' + b.textContent.trim()));
  check(JSON.stringify(periodTabs) === JSON.stringify(['weekpick:주차 정산', 'year:연별']), '기간 선택: 주차 정산·연별 2개 (' + periodTabs.join(' / ') + ')');
  check(await page.evaluate(() => !document.querySelector('[data-period="thisweek"]') && !document.querySelector('[data-period="lastweek"]')), '이번 주/지난주 버튼 제거');
  const topInfo = await page.evaluate(() => {
    const t = document.getElementById('totalFineCard'), w = document.getElementById('weekNav'), s = document.getElementById('weekSettleCard');
    return { tAbove: t.getBoundingClientRect().top <= s.getBoundingClientRect().top, navAbove: !w || w.getBoundingClientRect().bottom <= t.getBoundingClientRect().top + 1, hasNav: !!w };
  });
  check(topInfo.hasNav && topInfo.navAbove && topInfo.tAbove, '주차 선택 바 바로 아래(맨 위)에 총 정산금 카드');
  check(await page.evaluate(() => !document.getElementById('participantOverview')), '중복 전체 참가자 현황표 제거');
  const totalTxt = await textOf('#totalFine');
  check(/원$/.test(totalTxt), '주간 총 정산금 표시 (' + totalTxt + ')');
  check((await textOf('#totalFineCard')).indexOf('주간 총 정산금') >= 0, '주간 총 정산금 라벨');
  check(await exists('#weekSettleCard #weekSettleTbl'), '주간 정산표 테이블');
  const settleTxt = await textOf('#weekSettleCard');
  check(settleTxt.indexOf('일별 미션') >= 0 && settleTxt.indexOf('주별 미션') >= 0 && settleTxt.indexOf('주간 합계') >= 0, '정산표 열: 일별 미션·주별 미션·주간 합계');
  check(await exists('#weekTotalFine') && await exists('#weekDailyTotal') && await exists('#weekWeeklyTotal'), '정산표 하단 전체 합계(일별·주별·총계)');
  const settleNow = await page.evaluate(() => ({ total: document.getElementById('totalFine').textContent.trim(), foot: document.getElementById('weekTotalFine').textContent.trim(), daily: document.getElementById('weekDailyTotal').textContent.trim(), weekly: document.getElementById('weekWeeklyTotal').textContent.trim() }));
  results.settleThisWeek = settleNow;
  check(settleNow.total === settleNow.foot && settleNow.total.indexOf('원') >= 0, '주간 총 정산금 = 정산표 하단 전체 합계 (' + settleNow.total + ')');
  check(await exists('#weekHistoryCard #weekHistTbl'), '누적 주차별 정산 내역(접기/목록)');
  check((await page.evaluate(() => document.querySelectorAll('#weekHistTbl tbody tr').length)) >= 2, '주차별 정산 내역 행(지난주 포함)');
  check(await page.evaluate(() => document.querySelectorAll('.fine-card').length >= 2), '임원 계정별 벌금 카드(오너·임원)');
  check(await exists('#feedList .feed-item'), '최근 수행 요약 피드');
  check((await textOf('.feed-card')).indexOf('최근 수행 요약') >= 0 && (await textOf('.feed-card')).indexOf('조각말씀·감사일기 팝업') >= 0, '전체 현황: 최근 수행 요약 + 전체 글은 미션 팝업 안내');
  check((await textOf('#feedList')).indexOf('새벽 묵상 영상') >= 0, '최근 수행 요약 링크에 자동 제목 표시');
  // 주차 이동 ◀ / 드롭다운 / ▶
  await page.waitForSelector('#weekSelect');
  check(await exists('#weekPrev') && await exists('#weekNext'), '주차 정산: 이전주/다음주 버튼·드롭다운');
  const ws0 = await page.evaluate(() => TG.missions.periodWeek);
  await click('#weekPrev');
  await wait((w) => TG.missions.periodWeek < w, ws0);
  const ws1 = await page.evaluate(() => TG.missions.periodWeek);
  check(ws1 < ws0, '이전 주 이동 (' + ws0 + ' → ' + ws1 + ')');
  check((await textOf('#weekSettleCard')).indexOf('지난주') >= 0, '이전 주 → 지난주 정산표');
  await page.select('#weekSelect', ws0);
  await wait((w) => TG.missions.periodWeek === w, ws0);
  check(true, '주차 드롭다운 선택 → ' + ws0);
  await click('#weekNext');
  await wait((w) => TG.missions.periodWeek === w, ws0);
  check(true, '다음 주 이동 → ' + ws0);
  // 1223-14: 연별(◀ 2026년 ▶) — 선택 연도 1/1~12/31 주차/기록만 합산, 다른 해와 분리
  await click('[data-period="year"]');
  await wait(() => !!document.getElementById('fineYearLabel'));
  const yearInfo = await page.evaluate(() => {
    const y = TG.missions.fineYear();
    const rep = TG.missions.report(TG.missions.fineYearRange(y));
    return { y, label: document.getElementById('fineYearLabel').textContent.replace(/\s+/g, ' ').trim(), total: document.getElementById('totalFine').textContent, want: TG.won(rep.totalFine),
      prev: !!document.getElementById('fineYearPrev'), next: !!document.getElementById('fineYearNext'), noWeek: !document.getElementById('weekSelect'),
      title: document.getElementById('weekSettleCard').textContent, tf: document.getElementById('totalFineCard').textContent,
      settleRows: document.querySelectorAll('#weekSettleTbl .fine-settle-row').length, cardSettleRows: document.querySelectorAll('.fine-card .fine-settle-row').length, cards: document.querySelectorAll('.fine-card').length };
  });
  results.yearInfo = yearInfo;
  check(yearInfo.label.indexOf(yearInfo.y + '년') >= 0 && yearInfo.prev && yearInfo.next && yearInfo.noWeek, '연별 모드: ◀ ' + yearInfo.y + '년 ▶ · 주차 드롭다운 없음');
  check(yearInfo.total === yearInfo.want && yearInfo.title.indexOf('연간 정산표') >= 0 && yearInfo.tf.indexOf('연간 총 정산금') >= 0, '연별 2026: 연간 정산표 · 연간 총 정산금 = 2026년 합산 (' + yearInfo.total + ')');
  check(yearInfo.settleRows >= 2 && yearInfo.cardSettleRows === yearInfo.cards && yearInfo.cards >= 2, '전체 현황(연별): 참여자별 본인 정산 완료/미정산분 행(정산표·카드) 표시');
  await click('#fineYearPrev');
  await wait(() => document.getElementById('fineYearLabel').textContent.indexOf('2025년') >= 0);
  const y2025Info = await page.evaluate(() => ({ total: document.getElementById('totalFine').textContent, want: TG.won(TG.missions.report(TG.missions.fineYearRange(2025)).totalFine), label: document.getElementById('fineYearLabel').textContent }));
  check(y2025Info.total === y2025Info.want && y2025Info.total === '0원', '◀ 이전 해 2025년: 2025년 기록만 합산(기준일 이전 → 0원) · 2026년 금액 섞이지 않음');
  await click('#fineYearNext');
  await wait(() => document.getElementById('fineYearLabel').textContent.indexOf('2026년') >= 0);
  check((await textOf('#totalFine')) === yearInfo.want, '▶ 2026년 복귀 → 같은 연간 합계');
  await click('[data-period="weekpick"]');
  await wait(() => !!document.getElementById('weekSelect'));
  // 1223-15: 주차별 입금 완료/미납 토글 제거 — 총 정산금 카드는 본인 정산 완료/미정산분, 정산표 행·카드도 본인 정산 요약
  const fineUi0 = await page.evaluate(() => {
    const wk = TG.missions.periodWeek;
    const rep = TG.missions.report(TG.missions.weekRange(wk));
    const t = rep.users.find(u => u.totalFine > 0);
    return { wk: wk, total: rep.totalFine, target: t ? t.key : '', targetFine: t ? t.totalFine : 0, accBefore: JSON.stringify(TG.data.together_accounting || {}) };
  });
  results.fineUi = fineUi0;
  check(await page.evaluate(() => !!document.getElementById('totalFineSettled') && !!document.getElementById('totalFineRemain') && document.getElementById('totalFineSettled').textContent.indexOf('원') >= 0 && document.getElementById('totalFineRemain').textContent.indexOf('원') >= 0 && document.querySelectorAll('#app .fine-pay-btn, #app .fine-pay-badge').length === 0), '총 정산금 카드: 본인 정산 완료·미정산분 표시 · 주차별 입금 완료/미납 버튼 제거');
  check(await page.evaluate(() => document.querySelectorAll('#weekSettleTbl .fine-settle-row').length >= 1 && document.querySelectorAll('.fine-card .fine-settle-row').length >= 1), '정산표 행·벌금 카드: 본인 정산 완료 / 미정산분 요약 표시');
  if (fineUi0.target) {
    // 데이터 API(toggleFinePaid)는 유지되지만 화면에는 버튼이 나타나지 않음
    const paidData = await page.evaluate(async (o) => {
      await TG.missions.toggleFinePaid(o.wk, o.target);
      await new Promise(r => setTimeout(r, 120));
      const rec = ((TG.data.together_mission_config.finePaid || {})[o.wk] || {})[o.target];
      const out = { rec: rec, btns: document.querySelectorAll('#app .fine-pay-btn, #app .fine-pay-badge').length, accSame: JSON.stringify(TG.data.together_accounting || {}) === o.accBefore };
      await TG.missions.toggleFinePaid(o.wk, o.target);
      await new Promise(r => setTimeout(r, 120));
      out.off = !TG.missions.finePaidOf(o.wk, o.target);
      return out;
    }, fineUi0);
    results.finePaidUi = paidData;
    check(paidData.rec && paidData.rec.paid === true && paidData.btns === 0 && paidData.off && paidData.accSame, '벌금 입금 데이터 API·저장 경로는 유지되되 화면 버튼 0 · 회계 변경 0');
  }
  await page.evaluate(() => window.scrollTo(0, 0));
  await sleep(2700);
  await shot('08-mission-all');
  await overflow('미션(390)');
  // 홈으로 돌아가 연간 누적 벌금 확인
  await click('.bnav-btn[data-tab="home"]');
  await page.waitForSelector('#homeFineCard');
  check((await textOf('#homeFineCard')).indexOf('연간 누적 벌금') >= 0 && (await textOf('#homeAllFine')).indexOf('원') >= 0, '홈 연간 누적 벌금 요약 반영');
  check((await textOf('#homeFineCard')).indexOf('내 벌금') >= 0 && (await textOf('#homeFineCard')).indexOf('전체 벌금') >= 0, '홈 벌금 카드: 내 벌금 · 전체 벌금');

  /* ---------- 5. 출석부: 출석체크·통계·개근상 (부서 교제록은 교제록 탭) ---------- */
  console.log('\n[5] 출석부');
  await click('.bnav-btn[data-tab="meeting"]');
  const aTabs = await page.evaluate(() => Array.from(document.querySelectorAll('.a-seg .seg-btn')).map((b) => b.getAttribute('data-av')));
  results.aTabs = aTabs;
  check(JSON.stringify(aTabs) === JSON.stringify(['check', 'stats']), '출석부 서브탭 2개만: 출석체크·통계 (' + aTabs.join(',') + ')');
  check(!(await exists('[data-av="dept"]')) && (await textOf('.a-seg')).indexOf('부서 교제록') < 0, '출석부에 부서 교제록 서브탭 없음(중복 제거)');
  await click('#openMembersBtn');
  for (const [nm, role] of [['김출석', '임원'], ['이지각', '3기'], ['박결석', '2기']]) {
    await click('#addMemberBtn');
    await setVal('#mfName', nm); await setVal('#mfRole', role);
    await click('#mfSaveBtn');
    await page.waitForSelector('#addMemberBtn');
  }
  await click('.modal-x');
  check(await page.evaluate(() => Object.keys(TG.data.together_members).length === 3), '부서원 3명 등록');
  await sleep(2700);
  // 1223-09: 부서원 폼 형제(b)/자매(s) · 장기결석 + 사유 · 드래그 핸들
  const waitMember = (nm) => page.waitForFunction((n) => Object.values(TG.data.together_members || {}).some((m) => m.name === n), { timeout: 5000 }, nm);
  await click('#openMembersBtn');
  await click('#addMemberBtn');
  await setVal('#mfName', '선가영');
  await page.evaluate(() => document.getElementById('mfGenderS').click());
  check(await page.evaluate(() => document.getElementById('mfGenderS').checked && document.getElementById('mfGenderS').closest('.gender-opt').classList.contains('on') && !document.getElementById('mfGenderB').checked), '부서원 폼: 자매(s) 선택 토글');
  await click('#mfSaveBtn'); await waitMember('선가영');
  await click('#addMemberBtn');
  await setVal('#mfName', '위건오');
  await page.evaluate(() => { document.getElementById('mfGenderB').click(); document.getElementById('mfLongAbsent').click(); });
  check(await page.evaluate(() => { const r = document.getElementById('mfLongAbsentRow'); return !!r && r.style.display !== 'none'; }), '장기결석 체크 → 사유 입력칸 표시');
  await setVal('#mfLongAbsentReason', '군복무');
  await click('#mfSaveBtn'); await waitMember('위건오');
  await click('#addMemberBtn');
  await setVal('#mfName', '서주완');
  await page.evaluate(() => { document.getElementById('mfGenderB').click(); document.getElementById('mfLongAbsent').click(); });
  await click('#mfSaveBtn'); await waitMember('서주완');
  const extraInfo = await page.evaluate(() => {
    const out = {};
    Object.entries(TG.data.together_members || {}).forEach(([id, m]) => { out[m.name] = { id, gender: m.gender, order: m.order, active: m.active, longAbsent: m.longAbsent, longAbsentReason: m.longAbsentReason }; });
    return out;
  });
  results.extraMembers = extraInfo;
  check(extraInfo['선가영'].gender === 's' && extraInfo['선가영'].order === 4, '부서원 추가: 선가영 자매 s · order 4');
  check(extraInfo['위건오'].gender === 'b' && extraInfo['위건오'].longAbsent === true && extraInfo['위건오'].longAbsentReason === '군복무' && extraInfo['위건오'].order === 5, '부서원 추가: 위건오b · 장기결석 · 사유 군복무 · order 5');
  check(extraInfo['서주완'].gender === 'b' && extraInfo['서주완'].longAbsent === true && extraInfo['서주완'].order === 6, '부서원 추가: 서주완b · 장기결석 · order 6');
  await page.waitForSelector('#memberList .member-row');
  // 1223-13: 부서원 관리 전화·문자 바로 연결 — 💛 카톡 버튼 제거 · 직장인/비직장인 신분 배지
  const phoneMid = await page.evaluate(() => Object.entries(TG.data.together_members).find(([, m]) => m.name === '김출석')[0]);
  await page.evaluate((id) => TG.attendance.openMemberForm(id), phoneMid);
  await page.waitForSelector('#mfPhone');
  await setVal('#mfPhone', '010-1234-5678');
  await click('#mfSaveBtn');
  await page.waitForSelector('#addMemberBtn');
  const contactInfo = await page.evaluate((id) => {
    const row = document.querySelector('#memberList .member-row[data-mid="' + id + '"]');
    const c = row && row.querySelector('.member-contact');
    const others = Array.from(document.querySelectorAll('#memberList .member-row')).filter((r) => r.getAttribute('data-mid') !== id);
    return { has: !!c, call: c && c.querySelector('[data-contact="call"]').getAttribute('href'), sms: c && c.querySelector('[data-contact="sms"]').getAttribute('href'), kakao: !!(c && c.querySelector('[data-contact="kakao"]')), btnCount: c ? c.querySelectorAll('.contact-btn').length : 0, text: c ? c.textContent : '', duesChip: row ? (row.querySelector('.dues-chip') || {}).textContent : '', othersNoBtn: others.length > 0 && others.every((r) => !r.querySelector('.member-contact')) };
  }, phoneMid);
  results.memberContact = contactInfo;
  check(contactInfo.has && contactInfo.call === 'tel:01012345678' && contactInfo.sms === 'sms:01012345678' && !contactInfo.kakao && contactInfo.btnCount === 2 && contactInfo.text.indexOf('카톡') < 0, '부서원 관리: 전화(tel:)·문자(sms:)만 — 💛 카톡 버튼 제거');
  check(contactInfo.duesChip === '직장인', '부서원 관리 행: 회비 신분 배지(직장인) 표시');
  check(contactInfo.othersNoBtn, '번호 없는 부서원 행은 연결 버튼 깔끔히 생략');
  await overflow('부서원 관리 전화·문자(390)');
  // 1223-13: 직장인 → 비직장인 전환일 이력 (선가영 — 1월부터 직장인이던 기존 부서원)
  const syId = extraInfo['선가영'].id;
  await page.evaluate(async (id) => {
    await TG.db.patch('together_members/' + id, { duesType: 'worker', duesTypeHistory: [{ type: 'worker', effectiveDate: '2026-01-01' }] });
    TG.attendance.openMembers();
  }, syId);
  await page.waitForSelector('#memberList .member-row');
  await page.evaluate((id) => TG.attendance.openMemberForm(id), syId);
  await page.waitForSelector('#mfDuesNonworker');
  const duesForm0 = await page.evaluate(() => ({ histText: document.getElementById('mfDuesHist').textContent, effHidden: document.getElementById('mfDuesEffRow').style.display === 'none' }));
  check(duesForm0.histText.indexOf('2026-01-01 직장인') >= 0 && duesForm0.effHidden, '부서원 폼: 전환 이력 표시 · 같은 신분이면 전환일칸 숨김');
  await page.evaluate(() => document.getElementById('mfDuesNonworker').click());
  const effShown = await page.evaluate(() => { const r = document.getElementById('mfDuesEffRow'); return !!r && r.style.display !== 'none' && !!document.getElementById('mfDuesEffective'); });
  check(effShown, '신분 변경(비직장인) → 전환일 입력칸 표시');
  await setVal('#mfDuesEffective', '2026-07-01');
  await page.evaluate((id) => TG.attendance.saveMember(id), syId);
  await page.waitForFunction((id) => TG.data.together_members[id].duesType === 'nonworker', { timeout: 4000 }, syId);
  const syDues = await page.evaluate((id) => {
    const m = TG.data.together_members[id];
    const row = document.querySelector('#memberList .member-row[data-mid="' + id + '"]');
    return { type: m.duesType, hist: m.duesTypeHistory, at6: TG.attendance.duesTypeAt(m, 2026, 6), at7: TG.attendance.duesTypeAt(m, 2026, 7), badge: row ? row.querySelector('.dues-chip').textContent : '', text: row ? row.textContent.replace(/\s+/g, ' ') : '' };
  }, syId);
  results.syDues = syDues;
  check(syDues.type === 'nonworker' && Array.isArray(syDues.hist) && syDues.hist.length === 2 && syDues.hist[1].type === 'nonworker' && syDues.hist[1].effectiveDate === '2026-07-01' && syDues.at6 === 'worker' && syDues.at7 === 'nonworker' && syDues.badge === '비직장인' && syDues.text.indexOf('2026-07-01부터') >= 0, '부서원 폼: 직장인→비직장인 전환일(2026-07-01) 이력 저장 · 6월 직장인/7월 비직장인 · 목록 배지·전환일 표시');
  const memberRows = await page.evaluate(() => Array.from(document.querySelectorAll('#memberList .member-row')).map((r) => ({ id: r.getAttribute('data-mid'), cls: r.className, text: r.textContent.replace(/\s+/g, ' ').trim(), handle: !!r.querySelector('.drag-handle') })));
  check(memberRows.length === 6 && memberRows.every((r) => r.handle), '부서원 관리: 각 줄 왼쪽 ≡ 드래그 핸들');
  check(memberRows.some((r) => r.text.indexOf('선가영s') >= 0), '부서원 관리: 자매 이름 뒤 s 표시(선가영s)');
  const laRow = memberRows.find((r) => r.text.indexOf('위건오b') >= 0);
  check(!!laRow && laRow.cls.indexOf('long-absent') >= 0 && laRow.text.indexOf('장기결석') >= 0 && laRow.text.indexOf('사유: 군복무') >= 0, '부서원 관리: 위건오b 연한 회색 행·장기결석 배지·사유 표시');
  await sleep(2900);
  await shot('10b-members-manage');
  // 장기결석 해제 → 일반 행 → 다시 등록
  const sjwId = extraInfo['서주완'].id, laId = extraInfo['위건오'].id;
  await click('[data-la-toggle="' + sjwId + '"]');
  await page.waitForFunction((id) => TG.data.together_members[id].longAbsent === false, { timeout: 4000 }, sjwId);
  check(await page.evaluate((id) => { const r = document.querySelector('.member-row[data-mid="' + id + '"]'); return !!r && !r.classList.contains('long-absent'); }, sjwId), '장기결석 해제 → 연한 회색 해제(일반 부서원 복귀)');
  await click('[data-la-toggle="' + sjwId + '"]');
  await page.waitForFunction((id) => TG.data.together_members[id].longAbsent === true, { timeout: 4000 }, sjwId);
  check(true, '장기결석 다시 등록');
  // 드래그 앤 드롭: 목록에 보이는 마지막 줄(위건오) ≡ 핸들을 맨 위로 끌어 순서 변경
  await page.waitForSelector('#memberList .member-row .drag-handle');
  const dragInfo = await page.evaluate(() => {
    const list = document.getElementById('memberList');
    const lr = list.getBoundingClientRect();
    const rows = Array.from(list.querySelectorAll('.member-row'));
    let pick = null;
    for (const r of rows) {
      const hb = r.querySelector('.drag-handle').getBoundingClientRect();
      if (hb.top >= lr.top + 2 && hb.bottom <= lr.bottom - 2) pick = { r, h: hb };
    }
    const first = rows[0].getBoundingClientRect();
    return { id: pick.r.getAttribute('data-mid'), hx: pick.h.left + pick.h.width / 2, hy: pick.h.top + pick.h.height / 2, tx: pick.h.left + pick.h.width / 2, ty: first.top + 2 };
  });
  await page.mouse.move(dragInfo.hx, dragInfo.hy);
  await page.mouse.down();
  await page.mouse.move(dragInfo.tx, dragInfo.ty, { steps: 12 });
  await sleep(160);
  await page.mouse.up();
  await page.waitForFunction((id) => TG.data.together_members[id] && TG.data.together_members[id].order === 1, { timeout: 5000 }, dragInfo.id);
  check(true, '드래그 앤 드롭 → 맨 아래 부서원을 맨 위로 이동·order 1 저장');
  const orderAfterDrag = await page.evaluate(() => {
    const ms = Object.values(TG.data.together_members || {});
    const r0 = document.querySelector('#memberList .member-row');
    return { orders: ms.map((m) => m.order).sort((a, b) => a - b), first: r0 ? r0.getAttribute('data-mid') : '', firstText: r0 ? r0.textContent.replace(/\s+/g, ' ').trim() : '' };
  });
  check(JSON.stringify(orderAfterDrag.orders) === JSON.stringify([1, 2, 3, 4, 5, 6]), '드래그 후 order 1..6 재부여 (' + orderAfterDrag.orders.join(',') + ')');
  check(orderAfterDrag.first === dragInfo.id && orderAfterDrag.firstText.indexOf('위건오b') >= 0, '드래그한 위건오b가 목록 첫 줄');
  await click('.modal-x');
  await page.waitForFunction(() => !document.getElementById('modalRoot').innerHTML);
  // 2026-12-19(토) 자동 선택 확인
  await setVal('#attDate', '2026-12-19');
  await wait(() => document.querySelector('.sess-btn[data-sess="sat"]').classList.contains('active'));
  check(true, '날짜(토요일) 선택 → 청년회교제 자동 선택');
  const sessOrder = await page.evaluate(() => Array.from(document.querySelectorAll('.sess-btn')).map((b) => b.getAttribute('data-sess') + ':' + b.textContent.replace(/\d+/g, '').trim()));
  check(JSON.stringify(sessOrder) === JSON.stringify(['wed:수요말씀', 'sat:청년회교제', 'sun:주일말씀']), '출석체크 순서·명칭: 수(수요말씀)→토(청년회교제)→일(주일말씀) (' + sessOrder.join(' / ') + ')');
  const ids = await page.evaluate(() => { const o = {}; Object.entries(TG.data.together_members).forEach(([id, m]) => o[m.name] = id); return o; });
  await click('[data-m="' + ids['김출석'] + '"][data-s="present"]');
  await wait((id) => document.querySelector('[data-m="' + id + '"][data-s="present"]').classList.contains('on'), ids['김출석']);
  await sleep(120);
  await click('[data-m="' + ids['이지각'] + '"][data-s="late"]');
  await wait(() => document.querySelectorAll('.att-btn.late.on').length === 1);
  await sleep(120);
  check(await exists('#attReason_' + ids['이지각']), '지각 체크 → 사유 입력칸 표시');
  check((await page.$eval('#attReason_' + ids['이지각'], (e) => e.getAttribute('placeholder'))).indexOf('사유 입력') >= 0, '사유 입력 placeholder');
  await setVal('#attReason_' + ids['이지각'], '야근');
  await click('.att-reason-save[data-mid="' + ids['이지각'] + '"]');
  await page.waitForFunction((id) => TG.attendance.attReason('2026-12-19', 'sat', id) === '야근', { timeout: 4000 }, ids['이지각']);
  check(await page.evaluate((id) => TG.data.together_attendance['2026-12-19'].sat._reasons[id] === '야근', ids['이지각']), '지각 사유 입력·저장(_reasons)');
  await click('[data-m="' + ids['박결석'] + '"][data-s="absent"]');
  await wait(() => document.querySelectorAll('.att-btn.absent.on').length === 1);
  await sleep(120);
  check(await exists('#attReason_' + ids['박결석']), '결석 체크 → 사유 입력칸 표시');
  await setVal('#attReason_' + ids['박결석'], '감기');
  await page.$eval('#attReason_' + ids['박결석'], (e) => { e.focus(); e.blur(); });
  await page.waitForFunction((id) => TG.attendance.attReason('2026-12-19', 'sat', id) === '감기', { timeout: 4000 }, ids['박결석']);
  check(true, '결석 사유 blur 자동 저장');
  check(await page.evaluate(() => { const rec = TG.data.together_attendance['2026-12-19'].sat; const vals = Object.values(rec); return vals.filter((v) => v === true).length === 1 && vals.indexOf('late') >= 0 && vals.indexOf('absent') >= 0; }), '출석/지각/결석 터치 저장(true/late/absent)');
  check((await textOf('.att-summary')).indexOf('출석 1') >= 0, '출석 요약 카운트');
  // 1223-09: 장기결석 별도 구역 · 일반 목록과 분리
  const attLongInfo = await page.evaluate(() => {
    const box = document.getElementById('attLongAbsent'), main = document.getElementById('attMainList');
    return {
      exists: !!box,
      title: box ? box.textContent.replace(/\s+/g, ' ').trim().slice(0, 60) : '',
      names: box ? Array.from(box.querySelectorAll('.att-row .att-name b')).map((e) => e.textContent) : [],
      mainNames: main ? Array.from(main.querySelectorAll('.att-row .att-name b')).map((e) => e.textContent) : [],
      pale: box ? Array.from(box.querySelectorAll('.att-row')).every((r) => r.classList.contains('long-absent')) : false,
      hasReason: box ? box.textContent.indexOf('사유: 군복무') >= 0 : false
    };
  });
  results.attLong = attLongInfo;
  check(attLongInfo.exists && attLongInfo.title.indexOf('장기결석 (2명)') >= 0, '출석체크: 장기결석 (2명) 별도 구역');
  check(JSON.stringify(attLongInfo.names) === JSON.stringify(['위건오b', '서주완b']) && attLongInfo.pale && attLongInfo.hasReason, '장기결석 구역: 위건오b·서주완b(연한 회색)·사유 표시');
  check(attLongInfo.mainNames.indexOf('선가영s') >= 0 && attLongInfo.mainNames.indexOf('위건오b') < 0 && attLongInfo.mainNames.indexOf('서주완b') < 0, '출석체크 일반 목록: 선가영s 포함 · 장기결석자 분리');
  check((await textOf('.att-summary')).indexOf('미체크 1') >= 0, '출석 요약: 장기결석자 미체크 제외(일반 부서원 기준)');
  // 1223-14: 출석체크 이름 탭 → 참고사항(메모) 팝업 · 0ms 저장/삭제 · 📝
  const noteMid = ids['김출석'];
  await page.evaluate((id) => { const b = document.querySelector('#attMainList .att-row[data-mid="' + id + '"] .att-name-open'); b.scrollIntoView({ block: 'center' }); b.click(); }, noteMid);
  await page.waitForSelector('#memberNoteModal');
  const noteModal0 = await page.evaluate(() => ({
    name: (document.getElementById('memberNoteName') || {}).textContent, type: (document.getElementById('memberNoteType') || {}).textContent,
    call: !!document.querySelector('#memberNoteContact a[data-contact="call"]'), sms: !!document.querySelector('#memberNoteContact a[data-contact="sms"]'),
    callHref: (document.querySelector('#memberNoteContact a[data-contact="call"]') || {}).getAttribute ? document.querySelector('#memberNoteContact a[data-contact="call"]').getAttribute('href') : '',
    input: !!document.getElementById('memberNoteInput'), save: !!document.getElementById('memberNoteSaveBtn'), clear: !!document.getElementById('memberNoteClearBtn')
  }));
  results.noteModal0 = noteModal0;
  check(noteModal0.name === '김출석' && (noteModal0.type === '직장인' || noteModal0.type === '비직장인') && noteModal0.call && noteModal0.sms && noteModal0.callHref === 'tel:01012345678' && noteModal0.input && noteModal0.save && noteModal0.clear, '출석체크 이름 탭 → 참고사항 팝업(#memberNoteModal): 이름·신분·전화/문자·메모 입력/저장/지우기');
  await setVal('#memberNoteInput', '최근 시험기간');
  await click('#memberNoteSaveBtn');
  const noteInstant = await page.evaluate((id) => ({ local: (TG.data.together_members[id] || {}).note, msg: (document.getElementById('memberNoteMsg') || {}).textContent }), noteMid);
  check(noteInstant.local === '최근 시험기간', '참고사항 저장 → 0ms 낙관적 로컬 반영');
  await page.waitForFunction((id) => window.__db.together_members[id] && window.__db.together_members[id].note === '최근 시험기간', { timeout: 4000 }, noteMid);
  check(await page.evaluate((id) => window.__db.together_members[id].note === '최근 시험기간' && TG.data.together_members[id].note === '최근 시험기간', noteMid), 'together_members/<id>/note DB 저장');
  await shot('10c-member-note');
  await click('#memberNoteCloseBtn');
  await page.waitForFunction(() => !document.getElementById('modalRoot').innerHTML);
  check(await page.evaluate((id) => { const r = document.querySelector('#attMainList .att-row[data-mid="' + id + '"]'); return !!r && !!r.querySelector('.att-note-ico') && r.textContent.indexOf('📝') >= 0; }, noteMid), '메모가 있는 부서원 이름 옆 📝 아이콘');
  await page.evaluate((id) => TG.attendance.openMemberNote(id), noteMid);
  await page.waitForSelector('#memberNoteClearBtn');
  await click('#memberNoteClearBtn');
  await page.waitForFunction((id) => !(window.__db.together_members[id] && window.__db.together_members[id].note), { timeout: 4000 }, noteMid);
  check(await page.evaluate((id) => !(TG.data.together_members[id] || {}).note, noteMid), '지우기 → together_members/<id>/note 경로 삭제');
  await click('#memberNoteCloseBtn');
  await page.waitForFunction(() => !document.getElementById('modalRoot').innerHTML);
  check(await page.evaluate((id) => { const r = document.querySelector('#attMainList .att-row[data-mid="' + id + '"]'); return !!r && !r.querySelector('.att-note-ico'); }, noteMid), '메모 삭제 후 📝 아이콘 사라짐');
  // 스크린샷·이후 확인용으로 '차량지원 가능' 메모를 남겨 둔다
  await page.evaluate((id) => { TG.attendance.saveMemberNote(id, '차량지원 가능'); }, noteMid);
  await page.waitForFunction((id) => window.__db.together_members[id] && window.__db.together_members[id].note === '차량지원 가능', { timeout: 4000 }, noteMid);
  await page.evaluate(() => TG.attendance.render(document.getElementById('app')));
  await sleep(150);
  await page.evaluate(() => window.scrollTo(0, 0));
  await sleep(2800);
  await shot('10-attendance');
  await overflow('출석체크(390)');
  await checkAttDateRow('390', '2026-12-19', '(토)');
  // 1223-16: 출석체크 날짜 옆 요일 표시 · ◀▶ 수·토·일 이동 · 날짜↔모임 버튼 양방향 · 🚫 출석일 제외 버튼 위치
  await page.evaluate(() => TG.attendance.setCheckDate('2026-12-20')); // 일요일
  await sleep(150);
  const att16a = await page.evaluate(() => ({ dow: (document.getElementById('attDateDow') || {}).textContent, date: document.getElementById('attDate').value, sess: (document.querySelector('.sess-btn.active') || {}).getAttribute ? document.querySelector('.sess-btn.active').getAttribute('data-sess') : '' }));
  check(att16a.dow === '(일)' && att16a.date === '2026-12-20' && att16a.sess === 'sun' && await exists('#attDatePrev') && await exists('#attDateNext'), '출석체크 날짜 옆 요일 (일) · ◀▶ 버튼 · 주일말씀 활성');
  await click('#attDateNext');
  await wait(() => TG.attendance.state.checkDate === '2026-12-23' && TG.attendance.state.checkSession === 'wed');
  check(await page.evaluate(() => document.getElementById('attDateDow').textContent === '(수)' && document.querySelector('.sess-btn[data-sess="wed"]').classList.contains('active')), '▶ 12/20(일) → 12/23(수) · 요일 (수) · 수요말씀 자동 전환');
  await click('#attDateNext');
  await wait(() => TG.attendance.state.checkDate === '2026-12-26' && TG.attendance.state.checkSession === 'sat');
  check(await page.evaluate(() => document.getElementById('attDateDow').textContent === '(토)' && document.querySelector('.sess-btn[data-sess="sat"]').classList.contains('active')), '▶ 12/23(수) → 12/26(토) · 요일 (토) · 청년회교제 자동 전환');
  await click('#attDateNext');
  await wait(() => TG.attendance.state.checkDate === '2026-12-27' && TG.attendance.state.checkSession === 'sun');
  check(await page.evaluate(() => document.getElementById('attDateDow').textContent === '(일)' && document.querySelector('.sess-btn[data-sess="sun"]').classList.contains('active')), '▶ 12/26(토) → 12/27(일) · 요일 (일) · 주일말씀 자동 전환');
  await click('#attDatePrev');
  await wait(() => TG.attendance.state.checkDate === '2026-12-26' && TG.attendance.state.checkSession === 'sat');
  await click('#attDatePrev');
  await wait(() => TG.attendance.state.checkDate === '2026-12-23' && TG.attendance.state.checkSession === 'wed');
  await click('#attDatePrev');
  await wait(() => TG.attendance.state.checkDate === '2026-12-20' && TG.attendance.state.checkSession === 'sun');
  check(await page.evaluate(() => document.getElementById('attDateDow').textContent === '(일)' && document.querySelector('.sess-btn[data-sess="sun"]').classList.contains('active')), '◀ 12/23(수) → 12/20(일) · 요일 (일) · 주일말씀 자동 전환');
  // 모임 버튼 클릭 → 같은 주 해당 요일 날짜로 이동 (12/23 수요일 기준)
  await page.evaluate(() => TG.attendance.setCheckDate('2026-12-23'));
  await sleep(150);
  await click('.sess-btn[data-sess="sat"]');
  await wait(() => TG.attendance.state.checkDate === '2026-12-26' && TG.attendance.state.checkSession === 'sat');
  check(await page.evaluate(() => document.getElementById('attDate').value === '2026-12-26' && document.getElementById('attDateDow').textContent === '(토)'), '청년회교제 버튼 → 같은 주 토요일 12/26로 날짜 자동 이동 · 요일 (토)');
  await click('.sess-btn[data-sess="sun"]');
  await wait(() => TG.attendance.state.checkDate === '2026-12-27' && TG.attendance.state.checkSession === 'sun');
  check(await page.evaluate(() => document.getElementById('attDate').value === '2026-12-27' && document.getElementById('attDateDow').textContent === '(일)'), '주일말씀 버튼 → 같은 주 일요일 12/27 · 요일 (일)');
  await click('.sess-btn[data-sess="wed"]');
  await wait(() => TG.attendance.state.checkDate === '2026-12-23' && TG.attendance.state.checkSession === 'wed');
  check(await page.evaluate(() => document.getElementById('attDate').value === '2026-12-23' && document.getElementById('attDateDow').textContent === '(수)'), '수요말씀 버튼 → 같은 주 수요일 12/23 · 요일 (수)');
  // 날짜 직접 변경 → 요일이 수/토/일이면 모임 자동 일치, 다른 요일은 기존 모임 유지
  await setVal('#attDate', '2026-12-27');
  await wait(() => document.querySelector('.sess-btn[data-sess="sun"]').classList.contains('active'));
  check(await page.evaluate(() => document.getElementById('attDateDow').textContent === '(일)' && document.querySelector('.sess-btn[data-sess="sun"]').classList.contains('active')), '날짜 직접 변경(일) → 요일 (일) · 주일말씀 자동 일치');
  await setVal('#attDate', '2026-12-22');
  await sleep(150);
  check(await page.evaluate(() => document.getElementById('attDateDow').textContent === '(화)' && document.querySelector('.sess-btn[data-sess="sun"]').classList.contains('active')), '비모임 요일(화) 직접 선택 → 요일 (화) 표시 · 기존 모임(주일말씀) 유지');
  await page.evaluate(() => TG.attendance.setCheckDate('2026-12-19'));
  await sleep(200);
  // 🚫 출석일 제외 버튼이 수·토·일 모임 버튼 줄 위에 배치
  const exclPos = await page.evaluate(() => {
    const ex = document.getElementById('attExclToggleBtn'), seg = document.querySelector('.att-top .sess-seg'), dr = document.getElementById('attDateRow'), dt = document.getElementById('attDate');
    if (!ex || !seg || !dr || !dt) return null;
    const re = ex.getBoundingClientRect(), rs = seg.getBoundingClientRect(), rd = dr.getBoundingClientRect(), rt = dt.getBoundingClientRect();
    return { above: re.bottom <= rs.top + 2, inTopArea: re.top >= rd.top - 2 && re.top < rs.top, rightSide: re.left >= rt.right - 2, segTop: Math.round(rs.top), exBottom: Math.round(re.bottom) };
  });
  results.exclPos = exclPos;
  check(!!exclPos && exclPos.above && exclPos.inTopArea && exclPos.rightSide, '🚫 출석일 제외 버튼이 날짜 줄 오른쪽·수·토·일 모임 버튼 줄 위에 배치 (버튼 아래끝 ' + (exclPos ? exclPos.exBottom : 0) + ' ≤ 모임줄 위 ' + (exclPos ? exclPos.segTop : 0) + ')');
  await sleep(120);
  // 1223-09: 초기화 버튼 (전체 출석 옆) → 확인 후 상태·사유 전체 삭제
  check(await exists('#allPresentBtn') && await exists('#resetAttBtn') && (await textOf('#resetAttBtn')) === '초기화', '출석체크 툴바: 전체 출석 옆 초기화 버튼');
  await click('#resetAttBtn');
  await page.waitForSelector('.modal-box');
  check((await textOf('.modal-box')).indexOf('이 날짜·모임의 출석 기록과 사유를 모두 초기화할까요?') >= 0, '초기화 확인 모달 문구');
  await click('#confirmOk');
  await page.waitForFunction((id) => TG.attendance.attVal('2026-12-19', 'sat', id) === null, { timeout: 4000 }, ids['김출석']);
  const resetInfo = await page.evaluate((bId) => ({
    rec: (TG.data.together_attendance['2026-12-19'] || {}).sat || null,
    reason: TG.attendance.attReason('2026-12-19', 'sat', bId),
    reasonInput: !!document.getElementById('attReason_' + bId)
  }), ids['이지각']);
  check(resetInfo.rec === null && resetInfo.reason === '', '초기화 → 출석 상태·지각 사유 모두 삭제(DB 노드 제거)');
  check(resetInfo.reasonInput === false, '초기화 후 사유 입력칸 사라짐');
  // 통계용 Q4 데이터 시드 (앱의 저장 경로·형식 그대로)
  await page.evaluate(async ({ ids, laId }) => {
    const { '김출석': a, '이지각': b, '박결석': c } = ids;
    const seed = {
      '2026-12-05': { sat: { [a]: true, [b]: true, [c]: true, [laId]: true } },
      '2026-12-12': { sat: { [a]: true, [b]: 'late', [c]: true, [laId]: 'absent', _reasons: { [b]: '야근' } } },
      '2026-12-19': { sat: { [a]: true, [b]: true, [c]: true } },
      '2026-12-06': { sun: { [a]: true, [b]: true, [c]: true } },
      '2026-12-13': { sun: { [a]: true, [b]: true, [c]: 'absent' } },
      '2026-12-20': { sun: { [a]: true, [b]: true, [c]: 'absent' } },
      '2026-12-09': { wed: { [a]: true, [b]: true, [c]: 'late' } },
      '2026-12-16': { wed: { [a]: true, [b]: 'absent', [c]: true } }
    };
    await TG.db.set('together_attendance', seed);
    TG.attendance.state.stats = { periodType: 'quarter', year: 2026, quarter: 4, month: 12, half: 2, session: 'all', search: '' };
    TG.attendance.state.award = { year: 2026, quarter: 4 };
    TG.attendance.setView('stats');
  }, { ids, laId });
  await page.waitForSelector('#statRate');
  check((await textOf('#statRate')) === '88%', '분기별 전체 출석률 88%');
  check((await textOf('#statAvg')) === '2.6명', '평균 출석 인원 2.6명');
  check((await textOf('#statMeetings')) === '8회', '기록된 모임 8회');
  // 1223-09: 장기결석 제외 통계 · 개인별 표 order 순 · b/s 표시
  const statLong = await page.evaluate(() => ({
    note: document.getElementById('statLongNote') ? document.getElementById('statLongNote').textContent.replace(/\s+/g, ' ').trim() : '',
    names: Array.from(document.querySelectorAll('#statMembersTbl tbody .member-link')).map((e) => e.textContent.trim()),
    rows: document.querySelectorAll('#statMembersTbl tbody tr').length,
    awardTxt: document.getElementById('awardCard').textContent.replace(/\s+/g, ' ').trim()
  }));
  results.statLong = statLong;
  check(statLong.note.indexOf('장기결석 제외:') >= 0 && statLong.note.indexOf('위건오b') >= 0 && statLong.note.indexOf('사유: 군복무') >= 0 && statLong.note.indexOf('서주완b') >= 0, '출석 통계 하단: 장기결석 제외 안내(위건오b·서주완b·사유)');
  check(statLong.names.indexOf('위건오b') < 0 && statLong.names.indexOf('서주완b') < 0 && statLong.names.indexOf('선가영s') >= 0 && statLong.rows === 4, '개인별 통계: 장기결석자 제외 · b/s 표시 · 출석 대상 4명');
  check(statLong.awardTxt.indexOf('출석 대상 4명 기준') >= 0 && statLong.awardTxt.indexOf('장기결석 2명 제외') >= 0, '개근상: 출석 대상 4명 기준 · 장기결석 2명 제외');
  const badges = await page.evaluate(() => Array.from(document.querySelectorAll('#awardCard .award-badge')).map((e) => e.textContent.trim()));
  results.awardBadges = badges;
  check(badges.length === 6 && badges.filter((b) => b.indexOf('김출석') >= 0).length === 4, '개근상 배지 6개(김출석 4관왕) — ' + badges.join(', '));
  const statChips = await page.evaluate(() => Array.from(document.querySelectorAll('.stat-controls .chip-row .chip')).map((c) => (c.querySelector('.sf-full') || c).textContent.trim()));
  check(JSON.stringify(statChips) === JSON.stringify(['전체', '수요말씀', '청년회교제', '주일말씀']), '통계 모임 필터 순서·명칭: 전체·수요말씀·청년회교제·주일말씀 (' + statChips.join(',') + ')');
  const statCols = await page.evaluate(() => Array.from(document.querySelectorAll('#statMembersTbl thead th')).map((t) => t.textContent.trim()));
  check(JSON.stringify(statCols) === JSON.stringify(['이름', '수 출석', '수 결석', '토 출석', '토 결석', '일 출석', '일 결석', '출석률']), '개인별 통계 컬럼 순서: 수→토→일 (' + statCols.join(',') + ')');
  const awTxt = await textOf('#awardCard');
  check(awTxt.indexOf('수요말씀 개근') >= 0 && awTxt.indexOf('수요말씀 개근') < awTxt.indexOf('청년회교제 개근') && awTxt.indexOf('청년회교제 개근') < awTxt.indexOf('주일말씀 개근'), '개근상 순서: 수요말씀→청년회교제→주일말씀');
  // 1223-11: 개근상 분기별 / 연별 토글
  check(await page.evaluate(() => Array.from(document.querySelectorAll('#awardModeSeg .seg-btn')).map(b => b.textContent.trim()).join(',') === '분기별,연별' && !!document.querySelector('#awardModeSeg [data-am="quarter"].active')), '개근상 카드: 분기별 / 연별 미니 토글');
  await click('#awardModeSeg [data-am="year"]');
  check((await textOf('#awardCard .card-title')) === '🏆 연간' && (await textOf('#awardInfo')).indexOf('2026년 연간 (2026-01-01 ~ 2026-12-31)') >= 0 && await page.evaluate(() => document.querySelectorAll('#awardCard [data-aq]').length === 0), '연별 토글 → 🏆 연간·연간 기간·분기 칩 숨김 · 개근상 글자 없음');
  check(await page.evaluate(() => document.getElementById('awardCard').getAttribute('aria-label') === '연간 개근상' && document.getElementById('awardInfo').textContent.indexOf('출석 대상 4명 기준') >= 0 && document.getElementById('awardInfo').textContent.indexOf('장기결석 2명 제외') >= 0), '연별도 장기결석 제외 기준 유지 · aria-label 개근상 접근성');
  await click('#awardModeSeg [data-am="quarter"]');
  check((await textOf('#awardCard .card-title')) === '🏆 분기별' && await page.evaluate(() => document.querySelectorAll('#awardCard [data-aq]').length === 4), '분기별 토글 복귀 · 제목 🏆 분기별');
  const statNoAward = await page.evaluate(() => document.getElementById('app').textContent.indexOf('개근상') < 0 && !Array.from(document.querySelectorAll('#app .chip, #app .seg-btn')).some(e => e.textContent.indexOf('개근상') >= 0));
  check(statNoAward, '출석 통계 화면에 개근상 문구 0건');
  const pickerLine = await page.evaluate(() => {
    const row = document.getElementById('statPickerRow'); if (!row) return null;
    const y = Array.from(row.querySelectorAll('.stat-picker select, .stat-sf-row .chip')).map(e => { const r = e.getBoundingClientRect(); return Math.round((r.top + r.bottom) / 2); });
    const rs = row.getBoundingClientRect();
    return { same: Math.max(...y) - Math.min(...y) <= 3, count: y.length, fits: row.scrollWidth <= row.clientWidth + 1, rowH: Math.round(rs.height), overflow: document.documentElement.scrollWidth <= window.innerWidth + 1 };
  });
  results.pickerLine = pickerLine;
  check(!!pickerLine && pickerLine.same && pickerLine.count === 6 && pickerLine.fits && pickerLine.rowH <= 42 && pickerLine.overflow, '출석 통계: 연도·월 선택 + 전체·수요·청년·주일 필터가 한 줄 (' + (pickerLine ? pickerLine.rowH : 0) + 'px) · 넘침 0');
  // 세션 필터 · 월별 전환
  await page.evaluate(() => TG.attendance.setStat('session', 'sat'));
  await wait(() => document.querySelectorAll('.att-meet-tbl tbody tr').length === 3);
  check(true, '모임 구분 필터(토요일) → 3회');
  await page.evaluate(() => { TG.attendance.setStat('session', 'all'); TG.attendance.setStat('periodType', 'month'); TG.attendance.setStat('month', 12); });
  await wait(() => document.getElementById('statMeetings').textContent.indexOf('8회') >= 0);
  check(true, '월별 보기 전환');
  await page.evaluate(() => { TG.attendance.setStat('periodType', 'half'); TG.attendance.setStat('half', 2); });
  await wait(() => document.getElementById('statMeetings').textContent.indexOf('8회') >= 0);
  check(true, '반기별 보기 전환');
  await page.evaluate(() => { TG.attendance.setStat('periodType', 'year'); });
  await wait(() => document.getElementById('statMeetings').textContent.indexOf('8회') >= 0);
  check(true, '연별 보기 전환');
  await page.evaluate(() => { TG.attendance.setStat('periodType', 'quarter'); TG.attendance.setStat('quarter', 4); });
  await wait(() => document.getElementById('statRate').textContent === '88%');
  // 개인 상세 모달 (1223-12: 연간 달력 기본 → 월별 전환 · 1223-11: 전체/수/토/일 필터 + 날짜 클릭 확인·수정)
  await click('#statMembersTbl tbody tr:nth-child(2) .member-link');
  await page.waitForSelector('.modal-box');
  check((await textOf('.modal-box')).indexOf('출석 상세') >= 0, '개인 이름 클릭 → 날짜별 상세 이력');
  check((await textOf('.modal-box')).indexOf('사유') >= 0 && (await textOf('.modal-box')).indexOf('야근') >= 0, '출석 상세 이력에 지각·결석 사유(야근) 표시');
  // 1223-12: 연간 보기 기본 — 1~12월 · 해당 날짜(모임 요일+기록일)만 · 상태 배지
  check(await page.evaluate(() => Array.from(document.querySelectorAll('#attCalModeSeg .seg-btn')).map(b => b.textContent.trim() + (b.classList.contains('active') ? '*' : '')).join(',') === '연간*,월별'), '개인 출석 달력: 연간 / 월별 미니 전환 토글 · 기본값 연간');
  check(await page.evaluate(() => { const g = document.getElementById('attYearGrid'); return !!g && !document.getElementById('attCalGrid') && document.querySelectorAll('#attYearGrid .att-y-month').length === 12 && document.getElementById('attCalLabel').textContent.indexOf('2026년') >= 0 && !g.querySelector('[data-date="2026-01-05"]') && !!g.querySelector('.att-y-chip[data-date="2026-01-07"]'); }), '연간 달력: 2026년 1~12월 · 해당 날짜만(월요일 1/5 없음 · 수요일 1/7 있음)');
  check(await page.evaluate(() => { const c = document.querySelector('#attYearGrid .att-y-chip[data-date="2026-12-12"]'); const n = document.querySelector('#attYearGrid .att-y-chip[data-date="2026-01-14"]'); return !!c && !!c.querySelector('.att-cal-mark.late') && c.textContent.indexOf('△') >= 0 && c.classList.contains('st-late') && !!n && n.classList.contains('st-none') && n.textContent.indexOf('–') >= 0; }), '연간 달력 칩: 12/12 지각 주황 △ · 기록 없는 모임일 1/14 미체크 –');
  check(await page.evaluate(() => !!document.querySelector('#attYearGrid .att-y-chip[data-date="2026-12-19"] .att-cal-mark.present') && !!document.querySelector('#attYearGrid .att-y-chip[data-date="2026-12-16"] .att-cal-mark.absent') && document.querySelectorAll('#attYearGrid .att-y-chip[data-date="2026-12-12"] .att-cal-mark').length === 1), '연간 달력 칩: 12/19 출석 초록 ○ · 12/16 결석 빨강 ✕');
  check(await page.evaluate(() => Array.from(document.querySelectorAll('#attCalFilter .seg-btn')).map(b => b.textContent.trim()).join(',') === '전체,수,토,일'), '달력 미니 필터: 전체/수/토/일');
  await page.evaluate(() => TG.attendance.detailSetFilter('wed'));
  check(await page.evaluate(() => !!document.querySelector('#attYearGrid .att-y-chip[data-date="2026-12-16"]') && !document.querySelector('#attYearGrid .att-y-chip[data-date="2026-12-12"]') && document.querySelectorAll('#attYearGrid .att-y-chip').length < 60 && document.querySelectorAll('#attYearGrid .att-y-chip').length > 45), '연간 달력 수 필터: 수요일 날짜만(연간 약 52일)');
  await page.evaluate(() => TG.attendance.detailSetFilter('all'));
  await click('#attCalPrev');
  check((await textOf('#attCalLabel')).indexOf('2025년') >= 0, '연간 달력 ◀ 이전 해 → 2025년');
  await click('#attCalNext');
  check((await textOf('#attCalLabel')).indexOf('2026년') >= 0, '연간 달력 ▶ 다음 해 → 2026년');
  check(await page.evaluate(() => { const mb = document.querySelector('.modal-body'); return mb.scrollWidth <= mb.clientWidth + 1; }), '개인 출석 연간 달력 모달 가로 넘침 없음');
  await page.evaluate(() => { const c = document.getElementById('attCalCard'); if (c && c.scrollIntoView) c.scrollIntoView({ block: 'start' }); });
  await sleep(220);
  await page.evaluate(() => { const t = document.getElementById('toastRoot'); if (t) t.innerHTML = ''; });
  await shot('11c-member-calendar');
  // 연간 날짜 칩 탭 → 기존 확인·수정 팝업(#attDayEdit)
  await click('#attYearGrid .att-y-chip[data-date="2026-12-12"]');
  await page.waitForSelector('#attDayEdit');
  check(await page.evaluate(() => TG.topLayer().id === 'att:day' && !!document.getElementById('attDayEdit') && !!document.getElementById('attDetailBody') && !!document.getElementById('attYearGrid') && document.getElementById('attDayReason') && document.getElementById('attDayReason').value === '야근'), '연간 날짜 칩 탭 → 수정 팝업(두 번째 레이어) · 연간 달력 유지 · 사유 야근');
  await page.evaluate(() => TG.attendance.closeDayEdit());
  await page.waitForFunction(() => !document.getElementById('attDayEdit') && !!document.getElementById('attYearGrid'), { timeout: 4000 });
  await sleep(120);
  await page.evaluate(() => { const t = document.getElementById('toastRoot'); if (t) t.innerHTML = ''; });
  // 월별 전환 (1223-11 7열 달력 그대로)
  await click('#attCalModeSeg [data-dm="month"]');
  check(await page.evaluate(() => !!document.getElementById('attCalGrid') && !!document.getElementById('attCalFilter') && !document.getElementById('attYearGrid') && document.getElementById('attCalLabel').textContent.indexOf('2026년 12월') >= 0), '개인 출석 상세: 월별 전환 → 2026년 12월 달력');
  check(await page.evaluate(() => { const c = document.querySelector('#attCalGrid .att-cal-day[data-date="2026-12-12"]'); return !!c && !!c.querySelector('.att-cal-mark.late') && c.textContent.indexOf('△') >= 0; }), '달력: 12/12 지각 = 주황 △');
  check(await page.evaluate(() => { const c = document.querySelector('#attCalGrid .att-cal-day[data-date="2026-12-19"]'); return !!c && !!c.querySelector('.att-cal-mark.present') && c.textContent.indexOf('○') >= 0; }), '달력: 12/19 출석 = 초록 ○');
  check(await page.evaluate(() => { const c = document.querySelector('#attCalGrid .att-cal-day[data-date="2026-12-16"]'); return !!c && !!c.querySelector('.att-cal-mark.absent') && c.textContent.indexOf('✕') >= 0; }), '달력: 12/16 결석 = 빨강 ✕');
  await page.evaluate(() => TG.attendance.detailSetFilter('sat'));
  check(await page.evaluate(() => document.querySelector('#attCalFilter [data-df="sat"]').classList.contains('active') && document.querySelectorAll('#attCalGrid [data-date="2026-12-16"] .att-cal-mark').length === 0 && document.querySelectorAll('#attCalGrid [data-date="2026-12-12"] .att-cal-mark').length === 1), '달력 토 필터: 토요일 기록만 표시');
  await page.evaluate(() => TG.attendance.detailSetFilter('wed'));
  check(await page.evaluate(() => document.querySelectorAll('#attCalGrid [data-date="2026-12-16"] .att-cal-mark').length === 1 && document.querySelectorAll('#attCalGrid [data-date="2026-12-12"] .att-cal-mark').length === 0), '달력 수 필터: 수요일 기록만 표시');
  await page.evaluate(() => TG.attendance.detailSetFilter('all'));
  await click('#attCalPrev');
  check((await textOf('#attCalLabel')).indexOf('2026년 11월') >= 0, '달력 ◀ 이전 달 → 2026년 11월');
  await click('#attCalNext');
  check((await textOf('#attCalLabel')).indexOf('2026년 12월') >= 0, '달력 ▶ 다음 달 → 2026년 12월');
  await click('#attCalModeSeg [data-dm="year"]');
  check(await page.evaluate(() => !!document.getElementById('attYearGrid') && !document.getElementById('attCalGrid') && document.getElementById('attCalLabel').textContent.indexOf('2026년') >= 0), '월별 → 연간 전환 복귀');
  await click('#attCalModeSeg [data-dm="month"]');
  check(await page.evaluate(() => { const mb = document.querySelector('.modal-body'); return mb.scrollWidth <= mb.clientWidth + 1; }), '개인 출석 달력 모달 가로 넘침 없음');
  await page.evaluate(() => { const c = document.getElementById('attCalCard'); if (c && c.scrollIntoView) c.scrollIntoView({ block: 'start' }); });
  await sleep(220);
  await page.evaluate(() => { const t = document.getElementById('toastRoot'); if (t) t.innerHTML = ''; });
  await shot('11e-member-calendar-month');
  // 날짜 칸 탭 → 두 번째 레이어 확인·수정 팝업
  await click('#attCalGrid .att-cal-day[data-date="2026-12-12"]');
  await page.waitForSelector('#attDayEdit');
  check(await page.evaluate(() => TG.topLayer().id === 'att:day' && !!history.state && history.state.tgModal === 'att:day' && !!document.getElementById('attDayEdit') && !!document.getElementById('attDetailBody')), '날짜 칸 탭 → 두 번째 레이어 수정 팝업(히스토리 스택 att:day) · 달력 유지');
  check((await textOf('#attDayBody')).indexOf('청년회교제') >= 0 && (await textOf('#attDayStatusPill')) === '지각' && await page.evaluate(() => document.getElementById('attDayReason').value === '야근'), '날짜 팝업: 토요일→청년회교제 자동 매칭 · 현재 지각 · 사유 야근');
  await sleep(220);
  await page.evaluate(() => { const t = document.getElementById('toastRoot'); if (t) t.innerHTML = ''; });
  await shot('11d-member-day-edit');
  const daySync = await page.evaluate(() => { const t0 = performance.now(); document.querySelector('#attDayBtns [data-dstatus="present"]').click(); return { el: Math.round(performance.now() - t0), pill: document.getElementById('attDayStatusPill').textContent, cell: !!document.querySelector('#attCalGrid [data-date="2026-12-12"] .att-cal-mark.present') }; });
  results.daySync = daySync;
  check(daySync.pill === '출석' && daySync.cell, '상태 수정 → 0ms 즉시 팝업·달력 반영 (' + daySync.el + 'ms)');
  await page.waitForFunction(() => { const id = TG.attendance.detail.memberId; return TG.attendance.attVal('2026-12-12', 'sat', id) === 'present'; }, { timeout: 4000 });
  await page.evaluate(() => document.querySelector('#attDayBtns [data-dstatus="late"]').click());
  await page.waitForSelector('#attDayReason');
  await setVal('#attDayReason', '교통 지연');
  await click('#attDayReasonSave');
  await page.waitForFunction(() => { const id = TG.attendance.detail.memberId; return TG.attendance.attReason('2026-12-12', 'sat', id) === '교통 지연'; }, { timeout: 4000 });
  check(await page.evaluate(() => document.getElementById('attDetailHist').textContent.indexOf('교통 지연') >= 0), '지각 사유 저장 → 하단 이력 즉시 갱신');
  await page.evaluate(() => document.querySelector('#attDayBtns [data-dstatus="none"]').click());
  await page.waitForFunction(() => { const id = TG.attendance.detail.memberId; return TG.attendance.attVal('2026-12-12', 'sat', id) === null && TG.attendance.attReason('2026-12-12', 'sat', id) === ''; }, { timeout: 4000 });
  check(await page.evaluate(() => !!document.querySelector('#attCalGrid [data-date="2026-12-12"] .att-cal-mark.none') && document.getElementById('attDayStatusPill').textContent === '미체크'), '미체크(삭제) → 상태·사유 제거 · 달력 – 표시');
  // 원래 데이터(지각 + 야근)로 복원
  await page.evaluate(() => document.querySelector('#attDayBtns [data-dstatus="late"]').click());
  await page.waitForSelector('#attDayReason');
  await setVal('#attDayReason', '야근');
  await click('#attDayReasonSave');
  await page.waitForFunction(() => { const id = TG.attendance.detail.memberId; return TG.attendance.attVal('2026-12-12', 'sat', id) === 'late' && TG.attendance.attReason('2026-12-12', 'sat', id) === '야근'; }, { timeout: 4000 });
  check(await page.evaluate(() => !!document.querySelector('#attCalGrid [data-date="2026-12-12"] .att-cal-mark.late')), '원상 복원: 12/12 지각·야근 · 달력 △');
  // 뒤로가기(popstate) → 수정 팝업만 닫히고 개인 달력 모달 유지
  await page.evaluate(() => history.back());
  await page.waitForFunction(() => !document.getElementById('attDayEdit') && !!document.getElementById('attDetailBody') && !!document.getElementById('attCalGrid'), { timeout: 4000 });
  check(await page.evaluate(() => TG.attendance.detail && TG.attendance.detail.day === null && TG.topLayer() && TG.topLayer().id === 'modal'), '뒤로가기 → 수정 팝업만 닫히고 개인 달력(모달) 유지');
  await page.evaluate(() => TG.closeModal());
  await sleep(220);
  await page.evaluate(() => window.scrollTo(0, 0));
  await sleep(2800);
  await shot('11-stats');
  await page.evaluate(() => document.getElementById('awardCard').scrollIntoView({ block: 'start' }));
  await sleep(200);
  await shot('11b-stats-award');
  // 1223-09: 장기결석 해제 → 통계·출석률 즉시 복귀, 재등록 → 다시 제외
  await page.evaluate(async (id) => { await TG.attendance.toggleLongAbsent(id); TG.closeModal(); }, laId);
  await page.waitForFunction(() => document.getElementById('statRate').textContent === '85%', { timeout: 4000 });
  await sleep(160);
  const afterRelease = await page.evaluate(() => ({
    rate: document.getElementById('statRate').textContent,
    avg: document.getElementById('statAvg').textContent,
    names: Array.from(document.querySelectorAll('#statMembersTbl tbody .member-link')).map((e) => e.textContent.trim()),
    note: document.getElementById('statLongNote') ? document.getElementById('statLongNote').textContent : ''
  }));
  check(afterRelease.rate === '85%' && afterRelease.avg === '2.8명', '장기결석 해제 → 출석률 85%·평균 2.8명으로 즉시 복귀');
  check(afterRelease.names.indexOf('위건오b') >= 0 && afterRelease.note.indexOf('위건오') < 0, '해제 → 개인별 표에 위건오b 복귀 · 제외 안내에서 빠짐');
  await page.evaluate(async (id) => { await TG.attendance.toggleLongAbsent(id); TG.closeModal(); }, laId);
  await page.waitForFunction(() => document.getElementById('statRate').textContent === '88%', { timeout: 4000 });
  await sleep(160);
  check(true, '장기결석 재등록 → 출석률 88%로 다시 제외');
  await page.evaluate(() => TG.app.go('home'));
  await page.waitForSelector('#homeAttRate');
  const homeLong = await page.evaluate(() => ({ rate: document.getElementById('homeAttRate').textContent, sub: !!document.getElementById('homeAttSub'), txt: document.getElementById('homeAttCard').textContent }));
  check(homeLong.rate === '88%' && !homeLong.sub && homeLong.txt.indexOf('장기결석') < 0, '홈 연간 출석통계: 장기결석 2명 제외 반영(88%) · 상세 문구 없이 퍼센트만');
  await page.evaluate(() => TG.app.go('meeting'));
  await page.waitForSelector('.a-seg');
  await page.evaluate(() => TG.attendance.setView('stats'));
  await sleep(150);
  await overflow('통계(390)');

  /* ---------- 1223-15: 출석일 제외 · 출석 통계 엑셀/미리보기 · 개인 상세 동일 표 ---------- */
  console.log('\n[5b] 1223-15 출석일 제외·엑셀');
  await page.evaluate(() => { TG.app.go('meeting'); TG.attendance.setView('check'); TG.attendance.setCheckDate('2026-12-16'); });
  await page.waitForSelector('#attExclToggleBtn');
  await click('#attExclToggleBtn');
  await page.waitForSelector('#attExclPanel');
  check(await page.evaluate(() => {
    const chips = Array.from(document.querySelectorAll('#attExclPanel [data-exclq]')).map(b => b.textContent.trim());
    return JSON.stringify(chips) === JSON.stringify(['동계 수련회', '추석 연휴', '교회 행사']) && !!document.getElementById('attExclReason') && !!document.getElementById('attExclSaveBtn');
  }), '출석체크: 🚫 출석일 제외 토글 → 빠른 사유 칩(동계 수련회·추석 연휴·교회 행사)·직접 입력칸·저장');
  await click('#attExclPanel [data-exclq="동계 수련회"]');
  check((await page.$eval('#attExclReason', el => el.value)) === '동계 수련회', '빠른 사유 칩 탭 → 입력칸에 사유 채움');
  await click('#attExclSaveBtn');
  await page.waitForFunction(() => TG.attendance.isExcluded('2026-12-16', 'wed') && !!(window.__db.together_attendance._excluded || {})['2026-12-16_wed']);
  const exDb = await page.evaluate(() => window.__db.together_attendance._excluded['2026-12-16_wed']);
  results.attExclDb = exDb;
  check(exDb.excluded === true && exDb.reason === '동계 수련회' && exDb.date === '2026-12-16' && exDb.session === 'wed' && typeof exDb.at === 'number' && typeof exDb.by === 'string' && exDb.by.length > 0, '제외 저장: together_attendance/_excluded/2026-12-16_wed = {excluded,reason,date,session,at,by}');
  check(await page.evaluate(() => { const b = document.getElementById('attExclBanner'); return !!b && b.textContent.indexOf('출석일 제외됨') >= 0 && b.textContent.indexOf('동계 수련회') >= 0 && !!document.getElementById('attExclClearBtn') && !document.getElementById('attExclPanel'); }), '출석체크 상단 배너: 출석일 제외됨 (사유: 동계 수련회) · 제외 해제 버튼 · 입력칸 닫힘');
  await overflow('출석체크 제외(390)');
  await page.evaluate(() => { const t = document.getElementById('toastRoot'); if (t) t.innerHTML = ''; });
  await shot('10b-att-exclusion');
  await page.evaluate(() => { TG.attendance.setView('stats'); TG.attendance.state.stats = { periodType: 'quarter', year: 2026, quarter: 4, month: 12, half: 2, session: 'all', search: '' }; TG.attendance.render(document.getElementById('app')); });
  await wait(() => document.getElementById('statRate').textContent === '90%');
  check(await page.evaluate(() => document.getElementById('statRate').textContent === '90%' && document.getElementById('statMeetings').textContent === '7회'), '제외일은 통계 분모에서 자동 제외: 88% → 90% · 모임 8→7회');
  const expCollapsed = await page.evaluate(() => {
    const card = document.getElementById('attExportCard');
    const cards = Array.from(document.querySelectorAll('#app .card'));
    const body = document.getElementById('attExportBody'), tog = document.getElementById('attExportToggle');
    const award = document.getElementById('awardCard'), sr = document.getElementById('statRate');
    return { last: !!card && cards[cards.length - 1] === card, afterAward: !!award && award.getBoundingClientRect().bottom <= card.getBoundingClientRect().top + 1, open: card && card.getAttribute('data-open'), hidden: body && body.hidden, aria: tog && tog.getAttribute('aria-expanded'), chev: (card && card.querySelector('.att-exp-chev') || {}).textContent || '', txt: tog ? tog.textContent.replace(/\s+/g, ' ').trim() : '', statTop: sr ? Math.round(sr.getBoundingClientRect().top) : 0, exportTop: card ? Math.round(card.getBoundingClientRect().top) : 0, overflow: document.documentElement.scrollWidth > window.innerWidth + 1 };
  });
  results.expCollapsed = expCollapsed;
  check(expCollapsed.last && expCollapsed.afterAward && expCollapsed.open === '0' && expCollapsed.hidden === true && expCollapsed.aria === 'false' && expCollapsed.chev === '▾' && expCollapsed.txt.indexOf('📊 엑셀 추출 · 미리보기') >= 0 && expCollapsed.statTop < expCollapsed.exportTop && !expCollapsed.overflow, '출석 통계: 상단에 통계 타일 바로 보임 · 엑셀 추출 카드는 맨 아래 기본 접힘 한 줄(▾) "' + expCollapsed.txt + '"');
  await click('#attExportToggle');
  await wait(() => document.getElementById('attExportBody').hidden === false);
  const expOpened = await page.evaluate(() => { const card = document.getElementById('attExportCard'); return { open: card.getAttribute('data-open'), aria: document.getElementById('attExportToggle').getAttribute('aria-expanded'), chev: card.querySelector('.att-exp-chev').textContent, start: document.getElementById('attExpStart').value, end: document.getElementById('attExpEnd').value, preview: !!document.getElementById('attExportPreviewBtn'), overflow: document.documentElement.scrollWidth > window.innerWidth + 1 }; });
  results.expOpened = expOpened;
  check(expOpened.open === '1' && expOpened.aria === 'true' && expOpened.chev === '▴' && expOpened.start === '2026-01-01' && expOpened.end === '2026-12-20' && expOpened.preview && !expOpened.overflow, '엑셀 추출 카드 탭 → 펼침(▴): 기간 2026-01-01 ~ 2026-12-20 · 미리보기 버튼 표시');
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await sleep(200);
  await shot('11e-att-export-open');
  await click('#attExportPreviewBtn');
  await page.waitForSelector('#attExportPreview');
  const expUi = await page.evaluate(() => {
    const wrap = document.getElementById('attExportWrap');
    const ths = Array.from(document.querySelectorAll('#attExportTbl thead th')).map(t => t.textContent.replace(/\s+/g, ' ').trim());
    return {
      download: !!document.getElementById('attExportDownloadBtn') && document.getElementById('attExportDownloadBtn').textContent.indexOf('엑셀(.xls) 다운로드') >= 0,
      head3: ths.slice(0, 3), headN: ths.length, exclTh: ths.filter(t => t.indexOf('12/16(수)') >= 0 && t.indexOf('제외') >= 0).length,
      rows: document.querySelectorAll('#attExportTbl tbody tr').length, la: document.querySelectorAll('#attExportTbl .att-x-la-row').length,
      o: document.querySelectorAll('#attExportTbl .att-x-o').length, x: document.querySelectorAll('#attExportTbl .att-x-x').length, none: document.querySelectorAll('#attExportTbl .att-x-none').length, exCell: document.querySelectorAll('#attExportTbl .att-x-excl-cell').length,
      summary: document.getElementById('attExportSummary').textContent, exclList: !!document.getElementById('attExportExclTbl') && document.getElementById('attExportExclTbl').textContent.indexOf('동계 수련회') >= 0,
      wrapScroll: wrap.scrollWidth > wrap.clientWidth && wrap.clientWidth <= document.querySelector('.modal-body').clientWidth + 1, pageOverflow: document.documentElement.scrollWidth <= window.innerWidth + 1,
      firstNames: Array.from(document.querySelectorAll('#attExportTbl tbody th.att-x-name .att-x-nm')).slice(0, 4).map(e => e.textContent)
    };
  });
  results.attExportUi = expUi;
  check(expUi.download && expUi.head3.join('|') === '이름|출석/전체|출석률' && expUi.headN === 11, '미리보기 모달: 📥 엑셀(.xls) 다운로드 · 헤더 이름|출석/전체|출석률|날짜 8열');
  check(expUi.exclTh === 1 && expUi.rows === 6 && expUi.la === 2 && expUi.exCell === 6, '미리보기 표: 제외 열 헤더 표식 · 6행(대상 4+장기결석 2) · 제외 칸 6');
  check(expUi.o > 0 && expUi.x > 0 && expUi.none > 0 && expUi.exclList && expUi.summary.indexOf('기록된 모임 7회 (제외 1회)') >= 0, '미리보기 표: O/X/-/제외 셀 · 하단 제외일·사유 목록(동계 수련회) · 요약');
  check(expUi.wrapScroll && expUi.pageOverflow, '미리보기 표: 가로 스크롤(표 내부) · 페이지 가로 넘침 0');
  await page.evaluate(() => { const t = document.getElementById('toastRoot'); if (t) t.innerHTML = ''; const w = document.getElementById('attExportWrap'); if (w) w.scrollLeft = 420; const mb = document.querySelector('.modal-body'); if (mb) mb.scrollTop = 0; });
  await shot('11f-att-export-preview');
  await page.evaluate(() => {
    window.__attDl = null; window.__attBlob = null;
    window.__attCreateOrig = URL.createObjectURL;
    URL.createObjectURL = function (b) { window.__attBlob = b; return 'blob:att-xls-15'; };
    window.__attClickOrig = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function () { window.__attDl = { download: this.download, href: this.href }; };
  });
  await click('#attExportDownloadBtn');
  await wait(() => !!window.__attDl && !!window.__attBlob);
  const attXls = await page.evaluate(async () => {
    const buf = await window.__attBlob.arrayBuffer(); const u8 = new Uint8Array(buf); const text = new TextDecoder('utf-8').decode(u8);
    return { name: window.__attDl.download, bom: u8[0] === 0xEF && u8[1] === 0xBB && u8[2] === 0xBF, text: text };
  });
  results.attXls = { name: attXls.name, bom: attXls.bom, len: attXls.text.length };
  check(attXls.name === '동행부_출석통계_2026-01-01_2026-12-20.xls' && attXls.bom, '엑셀 다운로드: 동행부_출석통계_<start>_<end>.xls · UTF-8 BOM');
  check(['application/vnd.ms-excel', 'x:Orientation="Landscape"', '<x:FitWidth>1</x:FitWidth>', '이름', '출석/전체', '출석률', '12/16(수)', '>제외<', '동계 수련회', '>O<', '>X<'].every(t => attXls.text.indexOf(t) >= 0), '엑셀(.xls): Landscape·FitWidth 1 · 헤더/이름/O/X/제외 사유');
  await page.evaluate(() => { URL.createObjectURL = window.__attCreateOrig; HTMLAnchorElement.prototype.click = window.__attClickOrig; });
  await click('#attExportCloseBtn');
  await page.waitForFunction(() => !document.getElementById('attExportPreview'));
  // 개인 상세 동일 표 + 달력 제외 표시(연간/월별) + 날짜 팝업
  await page.evaluate(() => TG.attendance.openMemberDetail(TG.attendance.members(false)[0].id));
  await page.waitForSelector('#attDetailExportTbl');
  check(await page.evaluate(() => {
    const ths = Array.from(document.querySelectorAll('#attDetailExportTbl thead th')).map(t => t.textContent.replace(/\s+/g, ' ').trim());
    const rows = document.querySelectorAll('#attDetailExportTbl tbody tr');
    return ths.slice(0, 3).join('|') === '이름|출석/전체|출석률' && ths.some(t => t.indexOf('12/16(수)') >= 0 && t.indexOf('제외') >= 0) && rows.length === 1 && !!rows[0].querySelector('.att-x-excl-cell') && ths.length === 11;
  }), '개인 상세 팝업: 위와 동일한 표(이름|출석/전체|출석률|날짜·O/X/제외)');
  check(await page.evaluate(() => { const m = document.querySelector('#attYearGrid .att-y-chip[data-date="2026-12-16"] .att-cal-mark.excluded'); return !!m && m.textContent === '제외' && m.getAttribute('title').indexOf('동계 수련회') >= 0; }), '개인 연간 달력: 제외일 회색 제외 표시 · 사유 툴팁');
  await page.evaluate(() => TG.attendance.detailSetMode('month'));
  check(await page.evaluate(() => { const c = document.querySelector('#attCalGrid .att-cal-day[data-date="2026-12-16"]'); return !!c && !!c.querySelector('.att-cal-mark.excluded') && c.textContent.indexOf('제외') >= 0; }), '개인 월별 달력: 제외일 제외 표시');
  await click('#attCalGrid .att-cal-day[data-date="2026-12-16"]');
  await page.waitForSelector('#attDayEdit');
  check(await page.evaluate(() => { const b = document.getElementById('attDayBody'); return !!document.getElementById('attDayExcl') && b.textContent.indexOf('동계 수련회') >= 0 && document.getElementById('attDayStatusPill').textContent === '제외' && !!document.getElementById('attDayExclClearBtn'); }), '날짜 탭 팝업: 제외 사유 확인 · 제외 해제 버튼');
  await click('#attDayExclClearBtn');
  await page.waitForFunction(() => !TG.attendance.isExcluded('2026-12-16', 'wed') && !!document.getElementById('attDayBtns'));
  check(await page.evaluate(() => !(window.__db.together_attendance._excluded && window.__db.together_attendance._excluded['2026-12-16_wed'])), '달력 날짜 팝업에서 제외 해제 → _excluded 경로 삭제 · 상태 수정 버튼 복귀');
  await page.evaluate(() => TG.attendance.closeDayEdit());
  await page.evaluate(() => TG.closeModal());
  await page.waitForFunction(() => !document.querySelector('.modal-box'));
  await page.evaluate(() => { TG.attendance.state.stats = { periodType: 'quarter', year: 2026, quarter: 4, month: 12, half: 2, session: 'all', search: '' }; TG.attendance.setView('stats'); });
  await wait(() => document.getElementById('statRate').textContent === '88%');
  check(await page.evaluate(() => document.getElementById('statRate').textContent === '88%' && document.getElementById('statMeetings').textContent === '8회' && !(window.__db.together_attendance._excluded)), '제외 해제 후 통계 88%·8회 복귀 · _excluded 노드 정리');
  await overflow('통계(390)');
  // 부서 교제록 (교제록 탭 dept 서브탭)
  await click('.bnav-btn[data-tab="fellowship"]');
  await click('[data-ft="dept"]');
  await click('#fNew_dept');
  await page.waitForSelector('#fTitle');
  check(await page.evaluate(() => !!document.querySelector('#fPeopleBox [data-p="김출석"]') && !!document.querySelector('#fPeopleBox [data-p="이지각"]') && !!document.querySelector('#fPeopleBox [data-p="박결석"]') && !!document.querySelector('#fPeopleBox [data-p="선가영s"]') && !!document.getElementById('fPeopleAll') && !!document.getElementById('fPeopleNone')), '부서 교제록: 출석부 부서원 현황 터치 칩 연동 + 전체 선택/해제');
  check(await page.evaluate(() => !document.querySelector('#fPeopleBox [data-p="위건오b"]') && !document.querySelector('#fPeopleBox [data-p="서주완b"]')), '교제록 칩: 장기결석자는 제외');
  await click('#fPeopleBox [data-p="김출석"]');
  await wait(() => document.querySelector('#fPeopleBox [data-p="김출석"]').classList.contains('on'));
  await click('#fPeopleAll');
  await wait(() => document.querySelectorAll('#fPeopleBox .person-toggle.on').length === 4);
  check(await page.evaluate(() => TG.fellowship.form.people.length === 4), '부서 교제록 전체 선택 → 출석 대상 4명 다중 선택(장기결석 제외)');
  await click('#fPeopleNone');
  await wait(() => document.querySelectorAll('#fPeopleBox .person-toggle.on').length === 0);
  await click('#fPeopleBox [data-p="김출석"]');
  await click('#fPeopleBox [data-p="이지각"]');
  await click('#fPeopleBox [data-p="선가영s"]');
  await wait(() => document.querySelectorAll('#fPeopleBox .person-toggle.on').length === 3);
  await setVal('#fDate', '2026-12-19'); await setVal('#fTitle', '부서 송년회'); await setVal('#fPlace', '식당'); await setVal('#fBody', '함께 식사하며 나눔');
  await click('#fSaveBtn');
  await wait(() => document.querySelector('#app').textContent.indexOf('부서 송년회') >= 0);
  check(true, '부서 교제록 작성(칩 선택 3명)');
  check(await page.evaluate(() => { const e = Object.values(TG.data.together_fellowship).find((x) => x.title === '부서 송년회'); return e && e.people.indexOf('김출석') >= 0 && e.people.indexOf('이지각') >= 0 && e.people.indexOf('선가영s') >= 0; }), '칩으로 고른 참석자가 교제록에 저장(선가영s 포함)');
  check((await textOf('#fList_dept')).indexOf('선가영s') >= 0, '교제록 목록 참석자 칩에 선가영s 표시');
  await shot('12-dept-fellowship');
  await overflow('부서교제(390)');

  /* ---------- 6. 관리: 백업·보안 규칙·내 정보 ---------- */
  console.log('\n[6] 관리');
  await click('.bnav-btn[data-tab="admin"]');
  await click('[data-ad="backup"]');
  await click('#backupBtn');
  await wait(() => !!TG.admin.lastBackup);
  const backupInfo = await page.evaluate(() => { const b = JSON.parse(TG.admin.lastBackup); return { keys: Object.keys(b.data).sort(), users: Object.keys(b.data.together_users || {}).length, att: Object.keys(b.data.together_attendance || {}).length }; });
  check(backupInfo.keys.length === 12 && backupInfo.keys.every((k) => k.indexOf('together_') === 0) && backupInfo.keys.indexOf('together_events') >= 0, 'JSON 백업 12개 together_* 경로(일정 포함)');
  check(backupInfo.users === 2 && backupInfo.att === 8, '백업 내용(회원 2·출석 8일)');
  await click('[data-ad="rules"]');
  const rulesTxt = await textOf('#rulesPre');
  check(rulesTxt.indexOf('together_attendance') >= 0 && rulesTxt.indexOf('church_') < 0, '보안 규칙 안내(복붙용) 표시');
  await shot('13-admin-rules');
  await overflow('관리(390)');
  await click('[data-ad="me"]');
  check((await textOf('#app')).indexOf('비밀번호 변경') >= 0, '내 정보 화면');
  check(!(await exists('#installCard')) && !(await exists('#installBtnAdmin')), '관리(내 정보) 큰 설치 버튼·카드 제거');
  check(await exists('#notifPrefsCard'), '관리 → 내 정보 출석체크 알림 설정 카드');
  const npDef = await page.evaluate(() => ({ wed: document.getElementById('notif_wed_time').value, sat: document.getElementById('notif_sat_time').value, sun: document.getElementById('notif_sun_time').value, en: document.getElementById('notif_enabled').checked, text: document.getElementById('notifPrefsCard').textContent }));
  check(npDef.wed === '19:00' && npDef.sat === '18:30' && npDef.sun === '10:30' && npDef.en === true, '출석체크 알림 기본값 수 19:00 · 토 18:30 · 일 10:30');
  check(npDef.text.indexOf('FCM') >= 0 && npDef.text.indexOf('출석체크 알림') >= 0, '알림 설정 안내(FCM 준비 후 발송) 문구');
  await setVal('#notif_wed_time', '19:30');
  await page.evaluate(() => { const c = document.getElementById('notif_sat_on'); c.checked = false; c.dispatchEvent(new Event('change', { bubbles: true })); });
  await click('#notifPrefsSaveBtn');
  await wait(() => { const u = TG.data.together_users[TG.auth.me().key]; return !!(u && u.notifPrefs && u.notifPrefs.wed && u.notifPrefs.wed.time === '19:30'); });
  check(await page.evaluate(() => { const p = TG.data.together_users[TG.auth.me().key].notifPrefs; return p.wed.time === '19:30' && p.sat.on === false && p.sun.time === '10:30' && p.enabled === true; }), '알림 시간 수정 저장 → notifPrefs(수 19:30·토 끔·일 10:30)');
  check((await textOf('#toastRoot')).indexOf('알림 설정이 저장되었습니다') >= 0, '알림 설정 저장 토스트');
  await sleep(2700);
  await shot('15-admin-me');
  await overflow('내 정보(390)');
  // beforeinstallprompt 캡처 → 헤더 작은 아이콘 탭 → prompt() 실행, appinstalled → 모든 설치 버튼 숨김
  await page.evaluate(() => {
    window.__prompted = 0;
    const ev = new Event('beforeinstallprompt');
    ev.prompt = () => { window.__prompted++; };
    ev.userChoice = Promise.resolve({ outcome: 'accepted' });
    window.dispatchEvent(ev);
  });
  await click('#installBtnTop');
  await wait(() => window.__prompted === 1);
  check(true, '헤더 설치 아이콘 탭 → 저장된 프롬프트 prompt() 실행');
  await page.evaluate(() => { window.dispatchEvent(new Event('appinstalled')); });
  await wait(() => document.getElementById('installBtnTop').style.display === 'none');
  check(await page.evaluate(() => { const b = document.getElementById('installBtnTop'); return getComputedStyle(b).display === 'none' && document.documentElement.classList.contains('installed-app'); }), 'appinstalled 후 헤더 설치 아이콘 display:none');
  check(await page.evaluate(() => {
    const btns = Array.from(document.querySelectorAll('.install-btn, .gate-install-link'));
    return btns.every((b) => getComputedStyle(b).display === 'none' || b.offsetParent === null) && document.getElementById('installBtnTop').style.display === 'none';
  }), 'appinstalled 후 모든 설치 버튼 숨김');

  /* ---------- 6b. 회계 탭: 달별 수입·지출 2단 장부 · 이월/잔액 · PDF ---------- */
  console.log('\n[6b] 회계');
  await click('.bnav-btn[data-tab="accounting"]');
  await page.waitForSelector('#accLedger');
  const ymInfo = await page.evaluate(() => {
    const t = TG.today(); const [y, m] = t.split('-').map(Number);
    const py = m === 1 ? y - 1 : y, pm = m === 1 ? 12 : m - 1;
    const pad = (n) => ('0' + n).slice(-2);
    return { today: t, ym: t.slice(0, 7), prevYm: py + '-' + pad(pm), prevDate: py + '-' + pad(pm) + '-15', curDate: t };
  });
  results.accountingYm = ymInfo;
  check(await page.evaluate(() => document.querySelectorAll('#app input#accMonth[type="month"]').length === 1 && !!document.getElementById('accPrintBtn') && !!document.getElementById('accEditBtn') && !document.getElementById('accAddIncome') && !document.getElementById('accAddExpense')), '회계 상단: 월 선택·PDF 뽑기·✏️ 수정(기본 보기 전용 · +수입/+지출 숨김)');
  await click('#accEditBtn');
  await page.waitForSelector('#accAddIncome');
  check(await page.evaluate(() => !!document.getElementById('accEditDoneBtn') && document.getElementById('accEditDoneBtn').textContent.indexOf('완료(보기 모드)') >= 0 && !!document.getElementById('accAddIncome') && !!document.getElementById('accAddExpense') && !document.getElementById('accEditBtn')), '✏️ 수정 클릭 → 편집 모드: ✅ 완료(보기 모드) · + 수입 추가 · + 지출 추가 버튼 활성화');
  check((await textOf('#accLabel')) === ymInfo.ym.slice(0, 4) + '년 ' + Number(ymInfo.ym.slice(5)) + '월', '회계 기본 기준 월 = 이번 달 (' + ymInfo.ym + ')');
  const colGeom = await page.evaluate(() => { const a = document.getElementById('accIncomeCol').getBoundingClientRect(), b = document.getElementById('accExpenseCol').getBoundingClientRect(); return { leftIsIncome: a.left < b.left, sameRow: Math.abs(a.top - b.top) < 4, overlap: a.right > b.left + 1 }; });
  check(colGeom.leftIsIncome && colGeom.sameRow && !colGeom.overlap, '390 회계 2단: 왼쪽 수입 / 오른쪽 지출 나란히');

  const addAccUi = async (type, date, title, amount, memo) => {
    await click(type === 'income' ? '#accAddIncome' : '#accAddExpense');
    await page.waitForSelector('#accTitle');
    await setVal('#accDate', date);
    await setVal('#accTitle', title);
    await setVal('#accAmount', amount);
    if (memo) await setVal('#accMemo', memo);
    await click('#accSaveBtn');
    await page.waitForFunction(() => !document.getElementById('modalRoot').innerHTML);
  };
  // 전월 기록 → 전월 이월 잔액 확인
  await addAccUi('income', ymInfo.prevDate, '전월 헌금', '100000', '전월 1주차');
  await wait((ym) => TG.accounting.state.month === ym, ymInfo.prevYm);
  check(true, '저장 후 해당 달로 이동(전월)');
  await addAccUi('expense', ymInfo.prevDate.replace('-15', '-20'), '전월 간식비', '30000', '');
  check(await page.evaluate(() => { const v = TG.accounting.summary(TG.accounting.state.month); return v.monthIncome === 100000 && v.monthExpense === 30000 && v.balance === 70000; }), '전월 장부 집계 100,000 − 30,000 = 70,000');
  await setVal('#accMonth', ymInfo.ym);
  await wait((ym) => TG.accounting.state.month === ym, ymInfo.ym);
  // 이번 달 기록(금액 쉼표 자동 포맷)
  await click('#accAddIncome');
  await page.waitForSelector('#accAmount');
  await setVal('#accAmount', '200000');
  check((await page.$eval('#accAmount', (el) => el.value)) === '200,000', '금액 입력 쉼표 자동 표시(200,000)');
  await page.evaluate(() => TG.closeModal());
  await addAccUi('income', ymInfo.curDate, '주일 헌금', '200000', '');
  await addAccUi('income', ymInfo.curDate, '회비', '50000', '');
  await addAccUi('expense', ymInfo.curDate, '활동비', '80000', '문구류');
  await wait(() => TG.accounting.state.month === TG.today().slice(0, 7));
  const decUi = await page.evaluate(() => ({
    label: document.getElementById('accLabel').textContent,
    income: document.getElementById('accMonthIncome').textContent,
    expense: document.getElementById('accMonthExpense').textContent,
    net: document.getElementById('accMonthNet').textContent,
    carry: document.getElementById('accPrevCarry').textContent,
    cumIn: document.getElementById('accCumIncome').textContent,
    cumEx: document.getElementById('accCumExpense').textContent,
    bal: document.getElementById('accBalance').textContent,
    inTotal: document.getElementById('accIncomeTotal').textContent,
    exTotal: document.getElementById('accExpenseTotal').textContent,
    inRows: document.querySelectorAll('#accIncomeList .acc-row').length,
    exRows: document.querySelectorAll('#accExpenseList .acc-row').length,
    inHtml: document.getElementById('accIncomeList').innerHTML,
    exHtml: document.getElementById('accExpenseList').innerHTML
  }));
  results.accountingUi = decUi;
  check(decUi.income === '250,000원' && decUi.expense === '80,000원' && decUi.net === '170,000원', '당월 수입 250,000 · 지출 80,000 · 수지 170,000');
  check(decUi.carry === '70,000원' && decUi.cumIn === '350,000원' && decUi.cumEx === '110,000원' && decUi.bal === '240,000원', '전월 이월 70,000 · 누적 수입 350,000 · 누적 지출 110,000 · 현재 잔액 240,000');
  check(decUi.inTotal === '250,000원' && decUi.exTotal === '80,000원' && decUi.inRows === 2 && decUi.exRows === 1, '왼쪽 수입 2줄·합계 / 오른쪽 지출 1줄·합계');
  check(decUi.inHtml.indexOf('+200,000원') >= 0 && decUi.exHtml.indexOf('−80,000원') >= 0 && decUi.exHtml.indexOf('📝') >= 0, '2단 장부 행 금액·메모 표시');
  await overflow('회계(390)');
  await page.evaluate(() => window.scrollTo(0, 0));
  await sleep(2700);
  await shot('16-accounting');

  // 수정: 내역 줄 탭 → 수정 모달
  await click('#accIncomeList .acc-row[data-id]');
  await page.waitForSelector('#accTitle');
  check((await page.$eval('#accTitle', (e) => e.value)) === '주일 헌금', '내역 탭 → 수정 모달(내역명 표시)');
  await setVal('#accAmount', '220000');
  await setVal('#accTitle', '주일 헌금(수정)');
  await click('#accSaveBtn');
  await wait(() => !document.getElementById('modalRoot').innerHTML && document.getElementById('accMonthIncome').textContent === '270,000원');
  check((await textOf('#accBalance')) === '260,000원' && (await textOf('#accIncomeList')).indexOf('주일 헌금(수정)') >= 0, '내역 수정 → 당월 수입 270,000 · 잔액 260,000 · 제목 반영');
  // 삭제: 수정 모달의 삭제 → 확인
  await addAccUi('expense', ymInfo.curDate, '삭제 테스트', '10000', '');
  await wait(() => document.getElementById('accMonthExpense').textContent === '90,000원');
  await page.evaluate(() => { const id = Object.keys(TG.data.together_accounting).find((k) => TG.data.together_accounting[k].title === '삭제 테스트'); TG.accounting.rowClick(id); });
  await page.waitForSelector('#accDelBtn');
  await click('#accDelBtn');
  await page.waitForSelector('#confirmOk');
  check((await textOf('#confirmOk')) === '확인', '삭제 확인 모달');
  await click('#confirmOk');
  await wait(() => !document.getElementById('modalRoot').innerHTML && document.getElementById('accMonthExpense').textContent === '80,000원');
  check(await page.evaluate(() => !Object.values(TG.data.together_accounting).some((r) => r.title === '삭제 테스트')), '회계 내역 삭제');
  // 이전 달 / 다음 달
  await click('#accPrev');
  await wait((ym) => TG.accounting.state.month === ym, ymInfo.prevYm);
  check((await textOf('#accBalance')) === '70,000원', '이전 달 ◀ → 그 달 말까지 누적 잔액 70,000원');
  await click('#accNext');
  await wait((ym) => TG.accounting.state.month === ym, ymInfo.ym);
  check((await textOf('#accBalance')) === '260,000원', '다음 달 ▶ 복귀 잔액 260,000원');
  // 1223-15: 편집 완료(보기 모드) → 추가·수정·삭제 숨김 · 내역 탭은 보기 전용 상세
  await click('#accEditDoneBtn');
  await wait(() => !document.getElementById('accAddIncome') && !!document.getElementById('accEditBtn'));
  check(await page.evaluate(() => !document.getElementById('accAddIncome') && !document.getElementById('accAddExpense') && !!document.getElementById('accEditBtn') && document.getElementById('accEditBtn').textContent.indexOf('수정') >= 0 && !document.getElementById('accEditDoneBtn') && document.querySelectorAll('#accLedger .acc-row-edit, #accLedger .acc-row-del').length === 0), '✅ 완료(보기 모드) → +수입/+지출·줄 수정/삭제 버튼 숨김 · ✏️ 수정 버튼 복귀');
  await page.evaluate(() => { const id = Object.keys(TG.data.together_accounting).find((k) => TG.data.together_accounting[k].title === '주일 헌금(수정)'); TG.accounting.rowClick(id); });
  await page.waitForSelector('.acc-view');
  check(await page.evaluate(() => !!document.querySelector('.acc-view') && !document.getElementById('accSaveBtn') && !document.getElementById('accDelBtn') && document.getElementById('modalRoot').textContent.indexOf('내역') >= 0), '보기 모드: 내역 탭 → 보기 전용 상세(저장·삭제 버튼 없음)');
  await page.evaluate(() => TG.closeModal());
  await page.waitForFunction(() => !document.getElementById('modalRoot').innerHTML);
  await click('#accEditBtn');
  await page.waitForSelector('#accAddIncome');
  check(await page.evaluate(() => !!document.getElementById('accEditDoneBtn') && !!document.getElementById('accAddIncome') && document.querySelectorAll('#accLedger .acc-row').length === document.querySelectorAll('#accLedger .acc-row-edit').length && document.querySelectorAll('#accLedger .acc-row-del').length >= 1), '✏️ 수정 다시 탭 → 편집 모드 복귀(각 줄 ✏️·🗑 버튼)');
  // PDF 뽑기: window.print 호출 + 안내 토스트 + 인쇄 미디어
  await page.evaluate(() => { window.__printed = 0; window.__printOrig = window.print; window.print = function () { window.__printed++; }; });
  await click('#accPrintBtn');
  await page.waitForSelector('#accPdfPreview', { timeout: 5000 });
  check(await page.evaluate(() => window.__printed === 0 && !!document.getElementById('accPdfPreview') && !!document.getElementById('accPdfPaper') && !!document.getElementById('accPdfRotateBtn') && !!document.getElementById('accPdfPrintBtn') && !!document.getElementById('accPdfCloseBtn')), 'PDF 버튼 → 즉시 인쇄가 아닌 가로 A4 미리보기 모달(#accPdfPreview)');
  const apvInfo = await page.evaluate(() => { const p = document.getElementById('accPdfPaper'); const r = p.getBoundingClientRect(); const st = document.getElementById('accPdfStage').getBoundingClientRect(); return { ratio: p.getAttribute('data-ratio'), rw: Math.round(r.width), rh: Math.round(r.height), fits: r.left >= st.left - 2 && r.right <= st.right + 2, cols: document.querySelectorAll('#accPdfPaper .ap-tbl').length, scale: TG.accounting.preview.scale }; });
  results.apvInfo = apvInfo;
  check(apvInfo.ratio === '297:210' && apvInfo.fits && apvInfo.cols === 2, '미리보기: A4 가로 비율(297:210)·수입/지출 2단 표가 모달 안에 꽉 참 (' + apvInfo.rw + '×' + apvInfo.rh + 'px, scale ' + apvInfo.scale + ')');
  await page.evaluate(() => { const t = document.getElementById('toastRoot'); if (t) t.innerHTML = ''; });
  await shot('17b-accounting-pdf-preview');
  await click('#accPdfRotateBtn');
  check(await page.evaluate(() => document.getElementById('accPdfPreview').classList.contains('rotated') && document.getElementById('accPdfPaper').style.transform.indexOf('rotate(90deg)') >= 0), '↻ 가로 회전 보기 토글 → rotate(90deg)');
  await page.evaluate(() => { const t = document.getElementById('toastRoot'); if (t) t.innerHTML = ''; });
  await shot('17c-accounting-pdf-preview-rotated');
  await click('#accPdfRotateBtn');
  check(await page.evaluate(() => !document.getElementById('accPdfPreview').classList.contains('rotated') && document.getElementById('accPdfPaper').style.transform.indexOf('rotate(90deg)') < 0), '가로 회전 다시 탭 → 원래 보기');
  await click('#accPdfPrintBtn');
  await wait(() => window.__printed === 1);
  check((await textOf('#toastRoot')).indexOf('PDF로 저장') >= 0, '인쇄 / PDF 저장 → 인쇄 호출 + "PDF로 저장" 안내 토스트');
  await page.emulateMediaType('print');
  await sleep(250);
  const printInfo = await page.evaluate(() => {
    const vis = (sel) => { const el = document.querySelector(sel); if (!el) return false; const cs = getComputedStyle(el); const r = el.getBoundingClientRect(); return cs.display !== 'none' && cs.visibility !== 'hidden' && r.width > 0 && r.height > 0; };
    const area = document.getElementById('accPrintArea');
    const txt = area ? area.innerText.replace(/\s+/g, ' ').trim() : '';
    const cols = document.querySelector('.ap-cols');
    return {
      printVisible: vis('#accPrintArea'), screenHidden: !vis('.acc-screen'), navHidden: !vis('.bnav'), topHidden: !vis('.topbar'), toastHidden: !vis('#toastRoot'),
      hasHead: txt.indexOf('광양교회 청년회 동행부 회계장부') >= 0 && txt.indexOf('년') >= 0, hasOutDate: txt.indexOf('출력일:') >= 0, hasWriter: txt.indexOf('작성자:') >= 0,
      hasCarry: txt.indexOf('전월 이월 잔액') >= 0, hasCum: txt.indexOf('누적 수입') >= 0 && txt.indexOf('누적 지출') >= 0, hasBal: txt.indexOf('현재 잔액 (이월 포함)') >= 0 && txt.indexOf('260,000원') >= 0,
      inTbl: !!document.getElementById('accPrintIncomeTbl'), exTbl: !!document.getElementById('accPrintExpenseTbl'),
      cols: cols ? getComputedStyle(cols).gridTemplateColumns : '',
      dateW: (document.querySelector('.ap-date') || { getBoundingClientRect: () => ({ width: 0 }) }).getBoundingClientRect().width,
      noAuto: txt.indexOf('자동') < 0 && txt.indexOf('[자동·회비]') < 0,
      pageRule: (function () { try { const out = []; const walk = (rules) => { for (const r of rules) { if (r.cssText && r.cssText.indexOf('@page') === 0) out.push(r.cssText); if (r.cssRules) walk(r.cssRules); } }; for (const sh of document.styleSheets) walk(sh.cssRules); return out.join(' | '); } catch (e) { return ''; } })(),
      printBodyDisplay: getComputedStyle(document.body).backgroundColor
    };
  });
  results.printInfo = printInfo;
  check(printInfo.printVisible && printInfo.screenHidden && printInfo.navHidden && printInfo.topHidden && printInfo.toastHidden, '인쇄 미디어: PDF 전용 영역만 표시(상단바·하단네비·화면 UI·토스트 숨김)');
  check(printInfo.hasHead && printInfo.hasOutDate && printInfo.hasWriter && printInfo.hasCarry && printInfo.hasCum && printInfo.hasBal, '인쇄 미디어: 헤더·출력일·작성자·이월/누적/잔액 요약표');
  check(printInfo.inTbl && printInfo.exTbl && printInfo.cols.split(' ').length === 2, '인쇄 미디어: A4 가로 2단 표(왼쪽 수입·오른쪽 지출)');
  check(printInfo.pageRule.indexOf('landscape') >= 0 && printInfo.pageRule.indexOf('8mm 10mm') >= 0, '인쇄 @page A4 landscape · 여백 8mm 10mm (' + printInfo.pageRule + ')');
  check(printInfo.dateW > 0 && printInfo.dateW <= 52, '인쇄 날짜 열 폭 좁게 (' + Math.round(printInfo.dateW) + 'px ≤ 52px)');
  check(printInfo.noAuto, '인쇄 미디어 내역에 자동연동 문구·[자동·회비] 0건');
  await page.setViewport({ width: 1123, height: 794, deviceScaleFactor: 1 });
  await page.evaluate(() => window.scrollTo(0, 0));
  await sleep(300);
  const printWide = await page.evaluate(() => ({ iw: window.innerWidth, area: document.getElementById('accPrintArea').getBoundingClientRect().width, cols: document.querySelector('.ap-cols').getBoundingClientRect().width, tbl: document.getElementById('accPrintIncomeTbl').getBoundingClientRect().width, date: document.querySelector('.ap-date').getBoundingClientRect().width }));
  results.printWide = printWide;
  check(printWide.area >= printWide.iw - 2 && printWide.cols >= printWide.iw - 2 && printWide.tbl >= (printWide.cols - 12) / 2, '인쇄 미리보기 A4 가로 꽉 참 (영역 ' + Math.round(printWide.area) + 'px · 좌우 2단 ' + Math.round(printWide.cols) + 'px / ' + printWide.iw + 'px)');
  check(printWide.date > 0 && printWide.date <= 50, 'A4 가로 인쇄 날짜 열 48px 고정 (' + Math.round(printWide.date) + 'px)');
  await shot('17-accounting-print');
  await page.emulateMediaType('screen');
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
  await sleep(200);
  await page.evaluate(() => { window.print = window.__printOrig; TG.closeModal(); });
  await sleep(250);

  // 1223-10: 회계 엑셀(.xls) 다운로드 — PDF와 동일한 2단 표 HTML, UTF-8
  check(await exists('#acctExcelBtn') && (await textOf('#acctExcelBtn')).indexOf('엑셀') >= 0, '회계 툴바에 📊 엑셀 버튼 표시');
  await page.evaluate(() => {
    window.__dl = null; window.__dlBlob = null;
    window.__urlCreateOrig = URL.createObjectURL;
    URL.createObjectURL = function (b) { window.__dlBlob = b; return 'blob:acct-xls'; };
    window.__anchorClickOrig = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function () { window.__dl = { download: this.download, href: this.href }; };
  });
  await click('#acctExcelBtn');
  await wait(() => !!window.__dl && !!window.__dlBlob);
  const xlsInfo = await page.evaluate(async () => {
    const buf = await window.__dlBlob.arrayBuffer();
    const u8 = new Uint8Array(buf);
    const text = new TextDecoder('utf-8').decode(u8);
    return { download: window.__dl.download, mime: window.__dlBlob.type, b0: u8[0], b1: u8[1], b2: u8[2], text: text, len: text.length };
  });
  await page.evaluate(() => { URL.createObjectURL = window.__urlCreateOrig; HTMLAnchorElement.prototype.click = window.__anchorClickOrig; });
  results.excelExport = { download: xlsInfo.download, mime: xlsInfo.mime, bom: [xlsInfo.b0, xlsInfo.b1, xlsInfo.b2], len: xlsInfo.len };
  check(xlsInfo.download === '동행부_회계장부_' + ymInfo.ym + '.xls', '엑셀 클릭 → 동행부_회계장부_YYYY-MM.xls 다운로드 (' + xlsInfo.download + ')');
  check(xlsInfo.mime.indexOf('application/vnd.ms-excel') >= 0 && xlsInfo.b0 === 0xEF && xlsInfo.b1 === 0xBB && xlsInfo.b2 === 0xBF, 'XLS MIME application/vnd.ms-excel · UTF-8 BOM');
  check(xlsInfo.text.indexOf('charset="utf-8"') >= 0 && xlsInfo.text.indexOf('광양교회 청년회 동행부 회계장부 · ' + ymInfo.ym.slice(0, 4) + '년 ' + Number(ymInfo.ym.slice(5)) + '월') >= 0 && xlsInfo.text.indexOf('단위: 원') >= 0, 'XLS: UTF-8 meta · PDF와 동일한 상단 병합 제목·단위');
  check(xlsInfo.text.indexOf('>수입</th>') >= 0 && xlsInfo.text.indexOf('>지출</th>') >= 0 && xlsInfo.text.indexOf('<th>날짜</th><th>내역</th><th>금액</th><th>비고</th><th>날짜</th><th>내역</th><th>금액</th><th>비고</th>') >= 0, 'XLS: 수입|지출 2단 표 헤더(날짜·내역·금액·비고)');
  check(xlsInfo.text.indexOf('주일 헌금(수정)') >= 0 && xlsInfo.text.indexOf('회비') >= 0 && xlsInfo.text.indexOf('활동비') >= 0, 'XLS 좌우 행에 수입·지출 내역 포함');
  check(xlsInfo.text.indexOf('당월 수입 합계') >= 0 && xlsInfo.text.indexOf('270,000') >= 0 && xlsInfo.text.indexOf('당월 지출 합계') >= 0 && xlsInfo.text.indexOf('80,000') >= 0, 'XLS 당월 수입·지출 합계 행(천단위)');
  check(xlsInfo.text.indexOf('당월 수지') >= 0 && xlsInfo.text.indexOf('190,000') >= 0 && xlsInfo.text.indexOf('전월 이월 잔액') >= 0 && xlsInfo.text.indexOf('70,000') >= 0 && xlsInfo.text.indexOf('누적 수입') >= 0 && xlsInfo.text.indexOf('370,000') >= 0 && xlsInfo.text.indexOf('누적 지출') >= 0 && xlsInfo.text.indexOf('110,000') >= 0 && xlsInfo.text.indexOf('현재 잔액 (이월 포함)') >= 0 && xlsInfo.text.indexOf('260,000') >= 0, 'XLS 요약: 당월 수지·전월 이월·누적·현재 잔액');
  check(xlsInfo.text.indexOf('text-align:right') >= 0 && xlsInfo.text.indexOf('width:48px') >= 0 && xlsInfo.text.indexOf('background:#dcfce7') >= 0 && xlsInfo.text.indexOf('background:#fee2e2') >= 0, 'XLS 서식: 숫자 우측 정렬·날짜 48px·수입 초록/지출 빨강 헤더');
  check(xlsInfo.text.indexOf('<x:Layout x:Orientation="Landscape"/>') >= 0 && xlsInfo.text.indexOf('<x:FitWidth>1</x:FitWidth><x:FitHeight>1</x:FitHeight>') >= 0 && xlsInfo.text.indexOf('<x:FitToPage/>') >= 0, 'XLS: A4 가로(Landscape)·1×1 페이지 자동 맞춤(PageSetup·FitToPage)');
  check(xlsInfo.text.indexOf('>' + ymInfo.curDate.slice(5).replace('-', '/') + '<') >= 0 && xlsInfo.text.indexOf(ymInfo.curDate.replace(/-/g, '/')) < 0, 'XLS 날짜 MM/DD 표기 (PDF와 동일: ' + ymInfo.curDate.slice(5).replace('-', '/') + ')');
  check(xlsInfo.text.indexOf('colspan="4">현재 잔액 (이월 포함)<') >= 0 && xlsInfo.text.indexOf('colspan="4">260,000<') >= 0, 'XLS 요약표 8열 전체 폭(colspan 4+4)');
  check((await textOf('#toastRoot')).indexOf('회계장부 엑셀(XLS)을 저장했어요.') >= 0, '엑셀 저장 완료 토스트(XLS)');

  // 1223-11: 내역 35줄 이상도 PDF 미리보기·인쇄 1페이지 자동 맞춤 + XLS FitToPage
  const accSnap = await page.evaluate(() => JSON.parse(JSON.stringify(TG.data.together_accounting)));
  await page.evaluate(async () => {
    const ym = TG.accounting.ensureMonth();
    const big = {};
    for (let i = 1; i <= 35; i++) big['big_i' + i] = { type: 'income', date: ym + '-' + String((i % 28) + 1).padStart(2, '0'), title: '수입 내역 ' + i, amount: 1000 * i, memo: '', createdAt: 1000 + i };
    big['big_e1'] = { type: 'expense', date: ym + '-05', title: '지출 내역', amount: 5000, memo: '', createdAt: 2000 };
    await TG.db.set('together_accounting', big);
    TG.accounting.render(document.getElementById('app'));
    TG.accounting.openPdfPreview();
  });
  await page.waitForSelector('#accPdfPreview');
  await sleep(250);
  const fit35 = await page.evaluate(() => { const inner = document.querySelector('#accPdfPaper .ap-inner'); const zoom = document.querySelector('#accPdfPaper .apv-zoom'); const s = TG.accounting.preview.scale; const visH = inner.scrollHeight * s; return { s: s, innerH: inner.scrollHeight, visH: Math.round(visH), boxH: zoom.clientHeight, fits: visH <= zoom.clientHeight + 2, printScale: document.getElementById('accPrintArea').getAttribute('data-scale') }; });
  results.fit35 = fit35;
  check(fit35.s < 1 && fit35.s >= 0.3 && fit35.fits && fit35.boxH > 0, '내역 35줄 → 자동 스케일로 A4 가로 1페이지 안에 맞춤 (scale ' + fit35.s + ' · ' + fit35.visH + ' ≤ ' + fit35.boxH + 'px)');
  const xlsBig = await page.evaluate(() => TG.accounting.xls(TG.accounting.ensureMonth()));
  check(xlsBig.indexOf('<x:FitWidth>1</x:FitWidth><x:FitHeight>1</x:FitHeight>') >= 0 && xlsBig.indexOf('x:Orientation="Landscape"') >= 0 && xlsBig.indexOf('<x:FitToPage/>') >= 0, 'XLS(35줄): FitWidth 1·FitHeight 1·Landscape 1페이지 설정');
  await page.evaluate(() => TG.closeModal());
  await sleep(220);
  await page.evaluate(async (snap) => { await TG.db.set('together_accounting', snap); TG.accounting.render(document.getElementById('app')); }, accSnap);
  await sleep(250);

  // 1223-13: 회계 서브탭 — 수입·지출 장부 | 회비 납입 현황 · 단가 설정 · 수정 체크 → 자동 수입
  await page.waitForSelector('#accLedger');
  const accSubTabs = await page.evaluate(() => Array.from(document.querySelectorAll('.acc-seg .seg-btn')).map(b => b.getAttribute('data-accv') + ':' + b.textContent.trim()));
  check(JSON.stringify(accSubTabs) === JSON.stringify(['ledger:수입·지출 장부', 'dues:회비 납입 현황']), '회계 상단 서브탭 2개: 수입·지출 장부 | 회비 납입 현황');
  await click('.acc-seg [data-accv="dues"]');
  await page.waitForSelector('#duesTable');
  const duesInfo0 = await page.evaluate(() => {
    const all = TG.accounting.duesMembers();
    const vis = all.filter(m => !TG.attendance.isLongAbsent(m));
    const hiddenNames = all.filter(m => TG.attendance.isLongAbsent(m)).map(m => TG.attendance.displayName(m));
    return { rows: document.querySelectorAll('#duesTable tbody tr').length, members: vis.length, allMembers: all.length, hiddenNames: hiddenNames, tableText: document.getElementById('duesTable').textContent, cells: document.querySelectorAll('#duesTable .dues-cell').length, heads: Array.from(document.querySelectorAll('#duesTable thead th')).map(th => th.textContent.trim()), rates: document.getElementById('duesRates').textContent, editBtn: !!document.getElementById('duesEditBtn'), cfgBtn: !!document.getElementById('duesConfigBtn'), year: document.getElementById('duesYearLabel').textContent, mid: vis[0] ? vis[0].id : '', disp: vis[0] ? TG.attendance.displayName(vis[0]) : '', summary: document.getElementById('duesSummary').textContent };
  });
  results.duesInfo0 = duesInfo0;
  check(duesInfo0.rows === duesInfo0.members && duesInfo0.members >= 3 && duesInfo0.cells === duesInfo0.members * 12 && duesInfo0.heads[0] === '이름' && duesInfo0.heads[1] === '1월' && duesInfo0.heads[12] === '12월', '회비 납입 현황 표: 부서원 행 · 1~12월 칸 (' + duesInfo0.members + '명 × 12)');
  check(duesInfo0.hiddenNames.length >= 1 && duesInfo0.rows === duesInfo0.allMembers - duesInfo0.hiddenNames.length && duesInfo0.summary.indexOf('장기결석 ' + duesInfo0.hiddenNames.length + '명 숨김') >= 0 && duesInfo0.hiddenNames.every(n => duesInfo0.tableText.indexOf(n) < 0), '회비 납입 현황: 장기결석자 ' + duesInfo0.hiddenNames.join('·') + ' 표에서 숨김 · 숨김 안내');
  // 1223-15: 신분 배지 직/비 축약(파랑/보라) + title·aria-label 풀네임
  const duesBadges = await page.evaluate(() => Array.from(document.querySelectorAll('#duesTable .dues-badge')).map(e => ({ t: e.textContent.trim(), title: e.getAttribute('title'), aria: e.getAttribute('aria-label'), cls: e.className, fs: parseFloat(getComputedStyle(e).fontSize), bg: getComputedStyle(e).backgroundColor, cellW: Math.round(e.closest('th').getBoundingClientRect().width), clipped: e.scrollWidth > e.clientWidth + 1 })));
  results.duesBadges = duesBadges;
  check(duesBadges.length === duesInfo0.members && duesBadges.every(b => b.t === '직' || b.t === '비') && duesBadges.some(b => b.t === '직') && duesBadges.some(b => b.t === '비') && duesBadges.every(b => !b.clipped && ((b.t === '직' && b.title === '직장인' && b.aria === '직장인') || (b.t === '비' && b.title === '비직장인' && b.aria === '비직장인'))), '회비 납입 현황 신분 배지: 직/비 축약 + title·aria-label 풀네임 (잘림 0)');
  check(duesBadges.every(b => b.fs >= 10.5 && b.bg !== 'rgba(0, 0, 0, 0)') && duesBadges.some(b => b.cls.indexOf('dues-worker') >= 0) && duesBadges.some(b => b.cls.indexOf('dues-nonworker') >= 0), '신분 배지 가독성: 글씨 ' + Math.min(...duesBadges.map(b => b.fs)) + 'px · 직 파랑/비 보라 배경');
  check(duesInfo0.rates.indexOf('10,000원') >= 0 && duesInfo0.rates.indexOf('5,000원') >= 0 && duesInfo0.editBtn && duesInfo0.cfgBtn && duesInfo0.year === '2026년', '회비 납입 현황 상단: 단가(직장인 10,000원 · 비직장인 5,000원) · 수정 · 단가 설정');
  await overflow('회비 납입 현황(390)');
  await click('#duesConfigBtn');
  await page.waitForSelector('#duesCfgWorker');
  await setVal('#duesCfgWorker', '12,000'); await setVal('#duesCfgNonworker', '6,000');
  await click('#duesCfgSaveBtn');
  await wait(() => TG.accounting.duesConfig().worker === 12000 && TG.accounting.duesConfig().nonworker === 6000);
  check(await page.evaluate(() => document.getElementById('duesRates').textContent.indexOf('12,000원') >= 0), '단가 설정 저장 → 직장인 12,000원 반영');
  await click('#duesConfigBtn'); await page.waitForSelector('#duesCfgWorker');
  await setVal('#duesCfgWorker', '10,000'); await setVal('#duesCfgNonworker', '5,000'); await click('#duesCfgSaveBtn');
  await wait(() => TG.accounting.duesConfig().worker === 10000 && TG.accounting.duesConfig().nonworker === 5000);
  await click('#duesEditBtn');
  await page.waitForSelector('#duesSaveBtn');
  const editInfo = await page.evaluate(() => ({ hasPaidYm: !!document.getElementById('duesPaidYm'), paidYm: (document.getElementById('duesPaidYm') || {}).value, cancel: !!document.getElementById('duesCancelBtn'), editGone: !document.getElementById('duesEditBtn'), cellBtns: document.querySelectorAll('#duesTable .dues-cell-btn').length }));
  check(editInfo.hasPaidYm && editInfo.cancel && editInfo.editGone && editInfo.cellBtns === duesInfo0.members * 12, '수정 버튼 → 편집 모드(입금 반영 월 ' + editInfo.paidYm + ' · 취소 · 저장 · 12개월 체크 버튼)');
  const cellMid = duesInfo0.mid;
  for (const mo of [1, 2, 3, 4]) await click('#duesCell_' + cellMid + '_' + mo);
  check(await page.evaluate((mid) => [1, 2, 3, 4].every(mo => document.getElementById('duesCell_' + mid + '_' + mo).classList.contains('on')), cellMid), '편집 모드: 1~4월 셀 탭 → 체크(초록)');
  await click('#duesSaveBtn');
  await wait(() => TG.accounting.duesEdit === null && !!document.getElementById('duesEditBtn'), 6000);
  const duesSaved = await page.evaluate((o) => {
    const yr = TG.accounting.duesYear();
    const acct = TG.data.together_accounting || {};
    const auto = Object.values(acct).filter(x => x && x.source === 'dues');
    const e = auto.find(x => x.duesRef && x.duesRef.memberId === o.mid);
    const rec1 = TG.accounting.duesRec(yr, o.mid, 1), rec4 = TG.accounting.duesRec(yr, o.mid, 4);
    return { autoCount: auto.length, title: e ? e.title : '', amount: e ? e.amount : 0, date: e ? e.date : '', paidYm: e ? e.duesRef.paidYm : '', memo: e ? e.memo : '', rec1: rec1, rec4: rec4, summaryIncome: TG.accounting.summary(TG.today().slice(0, 7)).monthIncome, cellOn: !!document.querySelector('#duesTable .dues-cell.on[data-mid="' + o.mid + '"][data-m="1"]') };
  }, duesInfo0);
  results.duesSaved = duesSaved;
  check(duesSaved.autoCount === 1 && duesSaved.title === (duesInfo0.disp + ' 1-4월 회비 납입') && duesSaved.amount === 40000 && duesSaved.paidYm === '2026-12' && duesSaved.date === '2026-12-01' && duesSaved.memo === '회비 납입 현황 자동 연동', '저장 → 자동 수입 "' + duesInfo0.disp + ' 1-4월 회비 납입" 40,000원 · 2026-12 반영');
  check(duesSaved.rec1 && duesSaved.rec1.paid === true && duesSaved.rec1.paidYm === '2026-12' && duesSaved.rec1.amount === 10000 && duesSaved.rec1.type === 'worker' && duesSaved.rec4 && duesSaved.rec4.amount === 10000 && duesSaved.cellOn, 'duesPaid/<year>/<member>/<month> 저장: paid·paidYm·amount·type · 보기 전용 체크 표시');
  check(duesSaved.summaryIncome === 310000, '회계 장부 당월 수입에 자동 회비 수입 포함 (270,000 → 310,000원)');
  await click('.acc-seg [data-accv="ledger"]');
  await page.waitForSelector('#accLedger');
  check((await textOf('#accIncomeList')).indexOf('자동·회비') >= 0 && (await textOf('#accIncomeList')).indexOf(duesInfo0.disp + ' 1-4월 회비 납입') >= 0, '수입·지출 장부: [자동·회비] 배지 + 자동 수입 내역 표시');
  const dupXls = await page.evaluate(() => TG.accounting.xls(TG.today().slice(0, 7)));
  check(dupXls.indexOf('회비 납입') >= 0 && dupXls.indexOf('300,000') >= 0, '엑셀에도 자동 회비 수입·증가한 잔액 포함');
  // 1223-14: PDF·엑셀엔 [자동·회비] 배지·자동연동 문구 0 — 실제 적힌 내역명만
  const printDues = await page.evaluate(() => { const ym = TG.today().slice(0, 7); const list = TG.accounting.listMonth(ym), s = TG.accounting.summary(ym); return { print: TG.accounting.printHtml(ym, list, s, TG.auth.me()), xls: TG.accounting.xls(ym) }; });
  results.printDues = { hasAutoPrint: printDues.print.indexOf('자동') >= 0, hasAutoXls: printDues.xls.indexOf('자동') >= 0 };
  check(printDues.print.indexOf('자동') < 0 && printDues.xls.indexOf('자동') < 0 && printDues.print.indexOf('[자동·회비]') < 0 && printDues.xls.indexOf('[자동·회비]') < 0, 'PDF·엑셀 출력: [자동·회비] 배지·자동연동 문구 0건');
  check(printDues.print.indexOf(duesInfo0.disp + ' 1-4월 회비 납입') >= 0 && printDues.xls.indexOf(duesInfo0.disp + ' 1-4월 회비 납입') >= 0, 'PDF·엑셀에는 실제 적힌 내역명("' + duesInfo0.disp + ' 1-4월 회비 납입")만 출력');
  await click('.acc-seg [data-accv="dues"]');
  await page.waitForSelector('#duesTable');
  await page.evaluate(() => window.scrollTo(0, 0));
  const duesHead = await page.evaluate(() => {
    const yr = document.getElementById('duesYearRow'), rr = document.getElementById('duesRateRow');
    const edit = document.getElementById('duesEditBtn'), cfg = document.getElementById('duesConfigBtn'), rates = document.getElementById('duesRates'), lbl = document.getElementById('duesYearLabel');
    const er = edit && edit.getBoundingClientRect(), yr2 = yr && yr.getBoundingClientRect(), cr = cfg && cfg.getBoundingClientRect(), rr2 = rr && rr.getBoundingClientRect(), rt = rates && rates.getBoundingClientRect(), lr = lbl && lbl.getBoundingClientRect();
    return { hasYear: !!yr && !!edit && yr.contains(edit) && yr.contains(lbl), hasRate: !!rr && !!cfg && rr.contains(cfg) && rr.contains(rates), sameRow1: !!er && !!lr && er.top < yr2.bottom && er.bottom > yr2.top && Math.abs((er.top + er.bottom) / 2 - (lr.top + lr.bottom) / 2) < 10, sameRow2: !!cr && !!rt && cr.top < rr2.bottom && cr.bottom > rr2.top && Math.abs((cr.top + cr.bottom) / 2 - (rt.top + rt.bottom) / 2) < 10, twoRows: yr2.bottom <= rr2.top + 1, editTxt: edit ? edit.textContent.trim() : '', cfgTxt: cfg ? cfg.textContent.trim() : '', ratesTxt: rates ? rates.textContent.replace(/\s+/g, ' ').trim() : '', overflow: document.documentElement.scrollWidth > window.innerWidth + 1 };
  });
  results.duesHead = duesHead;
  check(duesHead.hasYear && duesHead.sameRow1 && duesHead.editTxt.indexOf('수정') >= 0, '회비 1줄: ◀ 2026년 ▶ + ✏️ 수정 같은 줄 (' + duesHead.editTxt + ')');
  check(duesHead.hasRate && duesHead.sameRow2 && duesHead.twoRows && duesHead.cfgTxt === '단가 설정' && duesHead.ratesTxt.indexOf('직장인') >= 0 && duesHead.ratesTxt.indexOf('비직장인') >= 0 && !duesHead.overflow, '회비 2줄: ' + duesHead.ratesTxt + ' + 단가 설정 같은 줄 · 2줄 초슬림 · 넘침 0');
  await sleep(2700);
  await shot('16b-accounting-dues');
  await overflow('회비 납입 현황 저장 후(390)');
  // 1223-16: 회비 납입 현황 이름 열 축소 → 한 화면에 월 칸 최대한 표시
  const dues16 = await page.evaluate(() => {
    const wrap = document.getElementById('duesWrap'), tbl = document.getElementById('duesTable'), nameTh = tbl.querySelector('.dues-name-th'), nameCell = tbl.querySelector('.dues-name-cell'), firstTd = tbl.querySelector('tbody .dues-td');
    const wr = wrap.getBoundingClientRect(), nr = nameTh.getBoundingClientRect(), nr2 = nameCell.getBoundingClientRect();
    const cellW = firstTd ? firstTd.getBoundingClientRect().width : 0;
    const visibleMonths = firstTd && cellW ? Math.floor((wr.right - nr.right) / cellW) : 0;
    const badge = nameCell.querySelector('.dues-badge');
    return { nameW: Math.round(nr.width), nameW2: Math.round(nr2.width), cellW: +cellW.toFixed(1), visibleMonths, wrapW: Math.round(wr.width), scroll: wrap.scrollWidth > wrap.clientWidth, badgeClipped: badge ? badge.getBoundingClientRect().right > nr2.right + 1 : true, rows: tbl.querySelectorAll('tbody tr').length };
  });
  results.dues16 = dues16;
  check(dues16.nameW >= 70 && dues16.nameW <= 112 && dues16.nameW2 <= 112 && dues16.visibleMonths >= 7 && dues16.badgeClipped === false && dues16.scroll, '390 회비 이름 열 축소: ' + dues16.nameW + 'px · 한 화면에 ' + dues16.visibleMonths + '개월 칸 표시(≥7) · 이름+직/비 배지 안 잘림');
  await click('#duesEditBtn'); await page.waitForSelector('#duesSaveBtn');
  for (const mo of [1, 2, 3, 4]) await click('#duesCell_' + cellMid + '_' + mo);
  await click('#duesSaveBtn');
  await wait(() => TG.accounting.duesEdit === null && !!document.getElementById('duesEditBtn'), 6000);
  check(await page.evaluate(() => Object.values(TG.data.together_accounting || {}).filter(x => x && x.source === 'dues').length === 0), '체크 해제 저장 → 자동 회비 수입 삭제');
  await page.evaluate(async (snap) => { await TG.db.set('together_accounting', snap); TG.ui.accView = 'ledger'; TG.accounting.state.month = TG.today().slice(0, 7); TG.accounting.render(document.getElementById('app')); }, accSnap);
  await sleep(250);

  // 부서원(park): 열람 전용 — +수입/+지출 없음 · 내역 탭은 메모 보기 모달
  await page.evaluate(() => TG.auth.logout());
  await page.waitForSelector('.gate-card', { visible: true });
  await click('.gate-tab:nth-child(2)');
  await setVal('#signupId', 'park'); await setVal('#signupName', '박부서원'); await setVal('#signupPw', 'pass'); await setVal('#signupPw2', 'pass');
  await click('#btnSignup');
  await wait(() => document.getElementById('authMsg').textContent.indexOf('승인') >= 0);
  await setVal('#loginId', 'choe'); await setVal('#loginPw', '1234'); await click('#btnLogin');
  await page.waitForSelector('#appShell', { visible: true, timeout: 8000 });
  await click('.bnav-btn[data-tab="admin"]'); await click('[data-ad="users"]');
  await page.waitForSelector('.approve-btn');
  await click('.approve-btn');
  await wait(() => !document.querySelector('.approve-btn'));
  await page.evaluate(() => TG.auth.logout()); await page.waitForSelector('.gate-card', { visible: true });
  await setVal('#loginId', 'park'); await setVal('#loginPw', 'pass'); await click('#btnLogin');
  await page.waitForSelector('#appShell', { visible: true, timeout: 8000 });
  await click('.bnav-btn[data-tab="accounting"]');
  await page.waitForSelector('#accLedger');
  check(await page.evaluate(() => !document.getElementById('accAddIncome') && !document.getElementById('accAddExpense') && !!document.getElementById('accReadonly') && !!document.getElementById('accPrintBtn')), '부서원: 회계 열람 전용(+수입/+지출 없음 · PDF 뽑기 가능)');
  await click('.acc-seg [data-accv="dues"]');
  await page.waitForSelector('#duesTable');
  check(await page.evaluate(() => !document.getElementById('duesEditBtn') && !document.getElementById('duesConfigBtn') && !!document.getElementById('duesReadonly') && document.querySelectorAll('#duesTable .dues-cell-btn').length === 0), '부서원: 회비 납입 현황 열람 전용(수정·단가 설정 없음)');
  await overflow('회비 납입 현황 부서원(390)');
  // 1223-16: 부서원(member)은 일정 열람 전용
  await click('.bnav-btn[data-tab="fellowship"]');
  await page.waitForSelector('#evSection');
  await sleep(150);
  const memEv = await page.evaluate(() => ({ add: !!document.getElementById('evAddBtn'), types: !!document.getElementById('evTypesBtn'), cal: !!document.getElementById('evCalBtn'), q: !!document.getElementById('evQ'), ro: document.getElementById('evSection').textContent.indexOf('열람 전용') >= 0, acts: document.querySelectorAll('#evList .ev-card-acts').length, addChk: document.querySelectorAll('#evList .ev-chk-add').length, delChk: document.querySelectorAll('#evList .ev-chk-del').length, boxesDisabled: Array.from(document.querySelectorAll('#evList .ev-chk-box')).every((b) => b.disabled), cards: document.querySelectorAll('#evList .ev-card').length, chips: document.querySelectorAll('#evFilter .ev-chip').length }));
  results.memEv = memEv;
  check(!memEv.add && !memEv.types && memEv.cal && memEv.q && memEv.ro && memEv.acts === 0 && memEv.addChk === 0 && memEv.delChk === 0 && memEv.boxesDisabled && memEv.cards >= 3 && memEv.chips === 4, '부서원: 일정 열람 전용(추가·종류 설정·수정·복사·삭제·체크 입력 없음 · 검색·필터·달력 가능)');
  await overflow('일정 부서원(390)');
  await click('#evCalBtn'); await page.waitForSelector('#evCal');
  await click('#evFilter .ev-chip[data-tid="youth"]');
  await page.evaluate((id) => { const bar = document.querySelector('.ev-cal-bar[data-date="2026-12-26"][data-eid="' + id + '"]'); if (bar) bar.click(); else TG.events.openDay('2026-12-26', id); }, evIdY);
  await page.waitForSelector('#evDaySheet');
  check(await page.evaluate((id) => !!document.getElementById('evDaySheet') && document.getElementById('evDayBody').textContent.indexOf('청년회 겨울 수련회') >= 0 && document.querySelector('#evDayBody .ev-day-item').getAttribute('data-eid') === id, evIdY), '부서원: 달력·종류 필터·날짜 팝업 열람 가능');
  await page.evaluate(() => TG.events.closeDay());
  await click('#evCalBtn');
  await click('#evFilter .ev-chip[data-tid="all"]');
  await sleep(120);
  // 1223-14: 부서원(member)은 참고사항 팝업 열람 전용
  await click('.bnav-btn[data-tab="meeting"]');
  await page.waitForSelector('#attMainList .att-name-open');
  const noteReadMid = await page.evaluate(() => Object.entries(TG.data.together_members).find(([, m]) => m.name === '김출석')[0]);
  await page.evaluate((id) => TG.attendance.openMemberNote(id), noteReadMid);
  await page.waitForSelector('#memberNoteModal');
  const roNote = await page.evaluate(() => ({ input: !!document.getElementById('memberNoteInput'), save: !!document.getElementById('memberNoteSaveBtn'), clear: !!document.getElementById('memberNoteClearBtn'), ro: (document.getElementById('memberNoteReadonly') || {}).textContent || '' }));
  check(!roNote.input && !roNote.save && !roNote.clear && roNote.ro.indexOf('차량지원 가능') >= 0, '부서원(member): 참고사항 팝업 열람 전용(입력·저장·지우기 없음 · 내용 열람)');
  await click('.modal-x');
  await page.waitForFunction(() => !document.getElementById('modalRoot').innerHTML);
  await click('.bnav-btn[data-tab="accounting"]');
  await page.waitForSelector('#duesTable');
  await click('.acc-seg [data-accv="ledger"]');
  await page.waitForSelector('#accLedger');
  check(await page.evaluate(() => document.querySelectorAll('#accIncomeList .acc-row, #accExpenseList .acc-row').length >= 3), '부서원: 회계 장부 열람');
  await click('#accIncomeList .acc-row');
  await page.waitForSelector('.modal-box');
  check((await textOf('.modal-box')).indexOf('내역') >= 0 && !(await exists('#accSaveBtn')), '부서원: 내역 탭 → 메모 보기 모달(수정 버튼 없음)');
  await page.evaluate(() => TG.closeModal());
  await overflow('회계 부서원(390)');
  // 오너 복귀
  await page.evaluate(() => TG.auth.logout()); await page.waitForSelector('.gate-card', { visible: true });
  await setVal('#loginId', 'choe'); await setVal('#loginPw', '1234'); await click('#btnLogin');
  await page.waitForSelector('#appShell', { visible: true, timeout: 8000 });

  /* ---------- 6c. 새로고침(부팅): 캐시 즉시 렌더 · "불러오는 중" 없음 ---------- */
  console.log('\n[6c] 캐시 즉시 렌더');
  await click('.bnav-btn[data-tab="accounting"]');
  await page.waitForSelector('#accBalance');
  const bootRes = await page.evaluate(async () => {
    const realFetch = window.fetch;
    window.fetch = (url, opt) => new Promise((res) => setTimeout(() => res(realFetch(url, opt)), 500));
    document.getElementById('appShell').style.display = 'none';
    TG.data = {};
    const p = TG.auth.boot();
    const immediate = {
      shellVisible: document.getElementById('appShell').style.display !== 'none',
      hasLoadingText: document.body.innerText.indexOf('불러오는 중') >= 0,
      hasBootEl: !!document.getElementById('boot'),
      hasAcc: !!document.getElementById('accBalance'),
      balance: (document.getElementById('accBalance') || {}).textContent || ''
    };
    await p;
    window.fetch = realFetch;
    return { immediate, after: { shellVisible: document.getElementById('appShell').style.display !== 'none', me: (TG.auth.me() || {}).id || '', balance: (document.getElementById('accBalance') || {}).textContent || '' } };
  });
  results.boot = bootRes;
  check(bootRes.immediate.shellVisible && bootRes.immediate.hasAcc && !bootRes.immediate.hasLoadingText && !bootRes.immediate.hasBootEl, '새로고침/동기화: 캐시로 즉시 렌더 · "불러오는 중" 오버레이 없음');
  check(bootRes.immediate.balance === '260,000원' && bootRes.after.balance === '260,000원' && bootRes.after.me === 'choe', '백그라운드 동기화 후에도 화면 유지(잔액 260,000원)');

  /* ---------- 6d. 1223-07: 탭 유지·스와이프·홈 카드 이동·햅틱·링크 제목 폴백 ---------- */
  console.log('\n[6d] 1223-07 탭 유지·스와이프·홈 이동·햅틱');
  await click('.bnav-btn[data-tab="meeting"]');
  await click('[data-av="stats"]');
  await page.waitForSelector('#statRate');
  check(await page.evaluate(() => { const r = JSON.parse(localStorage.getItem('tg_last_route') || 'null'); return !!r && r.tab === 'meeting' && r.aView === 'stats'; }), '마지막 탭·서브탭 localStorage 저장 (tg_last_route)');
  await page.evaluate(() => { TG.ui = { tab: 'home', fellowshipType: 'officer', mView: 'mine', aView: 'check' }; TG.app.start(); });
  await page.waitForSelector('#statRate');
  check(await page.evaluate(() => TG.ui.tab === 'meeting' && TG.ui.aView === 'stats'), '재시작(새로고침) → 보던 탭·서브탭 그대로 복원');
  await page.evaluate(() => { TG.app.go('mission'); TG.missions.setView('all'); });
  await page.waitForSelector('#totalFineCard');
  await page.evaluate(() => { TG.ui = { tab: 'home', fellowshipType: 'officer', mView: 'mine', aView: 'check' }; TG.app.start(); });
  await page.waitForSelector('#totalFineCard');
  check(await page.evaluate(() => TG.ui.tab === 'mission' && TG.ui.mView === 'all'), '미션 서브탭(전체 현황)도 새로고침 후 유지');

  const swipe = (dx) => page.evaluate((dx) => {
    const el = document.getElementById('app');
    const ts = new Event('touchstart', { bubbles: true }); Object.defineProperty(ts, 'touches', { value: [{ clientX: 300, clientY: 300 }] });
    el.dispatchEvent(ts);
    const te = new Event('touchend', { bubbles: true }); Object.defineProperty(te, 'changedTouches', { value: [{ clientX: 300 + dx, clientY: 304 }] });
    el.dispatchEvent(te);
    const fc = document.getElementById('app').firstElementChild;
    return { cls: fc ? fc.className : '', dir: TG.lastSwipeDir };
  }, dx);
  await page.evaluate(() => { TG.app.go('fellowship'); TG.fellowship.setType('dept'); });
  await page.waitForSelector('.f-seg');
  const swNext = await swipe(-120);
  await page.waitForFunction(() => TG.ui.fellowshipType === 'officer', { timeout: 4000 });
  results.swipeNext = swNext;
  check(swNext.cls.indexOf('swipe-in-') < 0 && swNext.dir === undefined, '왼쪽 스와이프 → 교제록 다음 서브탭(임원 교제록) · 방향 슬라이드 없이 즉시 전환(1223-20 원복)');
  const swPrev = await swipe(120);
  await page.waitForFunction(() => TG.ui.fellowshipType === 'dept', { timeout: 4000 });
  results.swipePrev = swPrev;
  check(swPrev.cls.indexOf('swipe-in-') < 0 && swPrev.dir === undefined, '오른쪽 스와이프 → 교제록 이전 서브탭(부서 교제록) · 방향 슬라이드 없이 즉시 전환(1223-20 원복)');
  // 1223-20 원복: touchmove 가로 저항감(rubber-band) 제거 — 가로로 끌어도 콘텐츠가 따라오지 않음
  const rub = await page.evaluate(() => {
    const el = document.getElementById('app');
    const ts = new Event('touchstart', { bubbles: true }); Object.defineProperty(ts, 'touches', { value: [{ clientX: 260, clientY: 300 }] });
    el.dispatchEvent(ts);
    const tm = new Event('touchmove', { bubbles: true }); Object.defineProperty(tm, 'touches', { value: [{ clientX: 210, clientY: 304 }] });
    el.dispatchEvent(tm);
    const fc = el.firstElementChild; const tr = fc ? fc.style.transform : '';
    const tc = new Event('touchcancel', { bubbles: true }); el.dispatchEvent(tc);
    return { tr, after: fc ? fc.style.transform : '' };
  });
  results.rubber = rub;
  check(rub.tr === '' && rub.after === '', '가로 touchmove 저항감 없음(translate3d 끌림 0) → 원래 방식 즉시 전환(1223-20 원복)');
  const segStay = await page.evaluate(() => {
    const seg = document.querySelector('.f-seg .seg-btn');
    const ts = new Event('touchstart', { bubbles: true }); Object.defineProperty(ts, 'touches', { value: [{ clientX: 300, clientY: 300 }] });
    seg.dispatchEvent(ts);
    const te = new Event('touchend', { bubbles: true }); Object.defineProperty(te, 'changedTouches', { value: [{ clientX: 170, clientY: 302 }] });
    seg.dispatchEvent(te);
    return TG.ui.fellowshipType;
  });
  check(segStay === 'dept', '.seg 영역에서 시작한 스와이프는 무시');
  await page.evaluate(() => { TG.app.go('mission'); TG.missions.setView('mine'); });
  await swipe(-120);
  await page.waitForFunction(() => TG.ui.mView === 'all', { timeout: 4000 });
  check(true, '미션 스와이프 → 전체 현황 · 벌금');
  await page.evaluate(() => { TG.app.go('meeting'); TG.attendance.setView('check'); });
  await swipe(-120);
  await page.waitForFunction(() => TG.ui.aView === 'stats', { timeout: 4000 });
  check(true, '출석부 스와이프 → 출석 통계');
  await page.evaluate(() => { TG.app.go('admin'); TG.admin.setView('me'); });
  await swipe(-120);
  await page.waitForFunction(() => TG.ui.adView === 'users', { timeout: 4000 });
  check(true, '관리 스와이프 → 회원 관리');

  // 홈 5카드 클릭 이동
  await page.evaluate(() => TG.app.go('home'));
  await page.waitForSelector('#homeAttCard');
  await page.click('#homeAttCard .card-title');
  await page.waitForFunction(() => TG.ui.tab === 'meeting' && TG.ui.aView === 'stats', { timeout: 4000 });
  check(true, '홈 출석통계 카드 클릭 → 출석부 통계');
  await page.evaluate(() => TG.app.go('home'));
  await page.waitForSelector('#homeFineCard');
  await page.click('#homeFineCard .card-title');
  await page.waitForFunction(() => TG.ui.tab === 'mission' && TG.ui.mView === 'all', { timeout: 4000 });
  check(true, '홈 연간 벌금 카드 클릭 → 미션 전체 현황 · 벌금');
  await page.evaluate(() => TG.app.go('home'));
  await click('#homeFellow_visit');
  await page.waitForFunction(() => TG.ui.tab === 'fellowship' && TG.ui.fellowshipType === 'visit', { timeout: 4000 });
  check(true, '홈 심방 교제록 바로가기 클릭 → 심방 교제록');
  await page.evaluate(() => TG.app.go('home'));
  await page.waitForSelector('#homeAccCard');
  await page.click('#homeAccCard .card-title');
  await page.waitForFunction(() => TG.ui.tab === 'accounting', { timeout: 4000 });
  check(true, '홈 회계 현재 잔액 카드 클릭 → 회계 탭');

  // 햅틱
  const hres = await page.evaluate(() => { window.__vib = []; TG._lastTouchHapticAt = 0; TG._tapHapticAt = 0; TG.haptic('tap'); TG.haptic('check'); TG.haptic('success'); TG.haptic('warn'); return window.__vib.slice(); });
  check(JSON.stringify(hres) === JSON.stringify([8, 14, [18, 30, 22], [30, 40, 30]]), 'TG.haptic 패턴: tap(8ms)/check/success/warn');
  await page.evaluate(() => { window.__vib = []; });
  await click('.bnav-btn[data-tab="home"]');
  check(await page.evaluate(() => window.__vib.indexOf(8) >= 0), '버튼 터치 전역 tap 햅틱(8ms 1틱)');
  // 1223-13: 한 번 누르면 딱 1번 — pointerdown tap 뒤 500ms 뒤 click 핸들러 success/toggle 호출해도 총 1회 진동
  const onceRes = await page.evaluate(() => {
    const b = document.createElement('button'); b.type = 'button'; b.textContent = '1회햅틱'; document.getElementById('app').appendChild(b);
    window.__vib = []; TG._tapHapticAt = 0; TG._lastTouchHapticAt = 0;
    b.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    return new Promise((resolve) => setTimeout(() => { TG.haptic('success'); TG.haptic('toggle'); TG.haptic('tap'); TG.haptic('check'); b.remove(); resolve(window.__vib.slice()); }, 500));
  });
  check(onceRes.length === 1 && onceRes[0] === 8, '한 번 누르면 햅틱 1회만: pointerdown tap → 500ms 뒤 click success/toggle/tap/check 모두 무시 (' + JSON.stringify(onceRes) + ')');
  await page.evaluate(() => { TG._lastTouchHapticAt = 0; TG._tapHapticAt = 0; });
  // 링크 제목 조회 실패 폴백
  const failTitle = await page.evaluate(async () => { window.__extMock = {}; TG.missions._titleCache = {}; return await TG.missions.fetchLinkTitle('https://no-title.example/x'); });
  check(failTitle === '', '링크 제목 조회 실패 → 빈 값 폴백(오류 없음)');

  /* ---------- 6e. 1223-08: 홈 이번 주 출첵 바로가기 · 뒤로가기 홈 이동/홈 1번 토스트 ---------- */
  console.log('\n[6e] 1223-08 홈 출첵 바로가기·뒤로가기');
  await page.evaluate(() => TG.app.go('home'));
  await page.waitForSelector('#homeAttQuick');
  const attQuickInfo = await page.evaluate(() => {
    const ws = TG.weekStart(TG.today());
    const exp = { wed: TG.addDays(ws, 2), sat: TG.addDays(ws, 5), sun: TG.addDays(ws, 6) };
    const out = { exp: exp, today: TG.today(), btns: {} };
    ['wed', 'sat', 'sun'].forEach((k) => {
      const b = document.getElementById('homeAttGo_' + k);
      out.btns[k] = b ? { text: b.textContent.replace(/\s+/g, ' ').trim(), date: b.getAttribute('data-date'), today: b.classList.contains('today') } : null;
    });
    return out;
  });
  results.attQuick = attQuickInfo;
  check(!!attQuickInfo.btns.wed && !!attQuickInfo.btns.sat && !!attQuickInfo.btns.sun, '홈 출석통계 카드 하단 이번 주 출첵 3버튼');
  check(attQuickInfo.btns.wed.date === attQuickInfo.exp.wed && attQuickInfo.btns.sat.date === attQuickInfo.exp.sat && attQuickInfo.btns.sun.date === attQuickInfo.exp.sun, '이번 주(월~일) 수·토·일 날짜 계산 (' + attQuickInfo.exp.wed + ' / ' + attQuickInfo.exp.sat + ' / ' + attQuickInfo.exp.sun + ')');
  check(attQuickInfo.btns.wed.text.indexOf('수요말씀 체크') >= 0 && attQuickInfo.btns.sat.text.indexOf('청년회교제 체크') >= 0 && attQuickInfo.btns.sun.text.indexOf('주일말씀 체크') >= 0, '버튼 라벨: 수요말씀·청년회교제·주일말씀 체크');
  check(attQuickInfo.btns.wed.text.indexOf('(' + (+attQuickInfo.exp.wed.slice(5, 7)) + '/' + (+attQuickInfo.exp.wed.slice(8, 10)) + ')') >= 0, '버튼 날짜(M/D) 표시');
  check(attQuickInfo.btns.wed.today === (attQuickInfo.today === attQuickInfo.exp.wed) && attQuickInfo.btns.sat.today === (attQuickInfo.today === attQuickInfo.exp.sat) && attQuickInfo.btns.sun.today === (attQuickInfo.today === attQuickInfo.exp.sun), '오늘 요일에 해당하는 버튼만 강조');
  const clickAttQuick = async (k, sess) => {
    await page.evaluate(() => TG.app.go('home'));
    await page.waitForSelector('#homeAttQuick');
    await click('#homeAttGo_' + k);
    await page.waitForFunction((s) => TG.ui.tab === 'meeting' && TG.ui.aView === 'check' && TG.attendance.state.checkSession === s, { timeout: 4000 }, sess);
    return await page.evaluate(() => ({ tab: TG.ui.tab, view: TG.ui.aView, date: TG.attendance.state.checkDate, sess: TG.attendance.state.checkSession, attDate: (document.getElementById('attDate') || {}).value || '', active: document.querySelector('.sess-btn.active') ? document.querySelector('.sess-btn.active').getAttribute('data-sess') : '' }));
  };
  const qWed = await clickAttQuick('wed', 'wed');
  check(qWed.date === attQuickInfo.exp.wed && qWed.attDate === attQuickInfo.exp.wed && qWed.sess === 'wed' && qWed.active === 'wed', '수요말씀 버튼 → 출석부 출석체크 수요일(' + attQuickInfo.exp.wed + ')');
  const qSat = await clickAttQuick('sat', 'sat');
  check(qSat.date === attQuickInfo.exp.sat && qSat.attDate === attQuickInfo.exp.sat && qSat.sess === 'sat' && qSat.active === 'sat', '청년회교제 버튼 → 출석부 출석체크 토요일(' + attQuickInfo.exp.sat + ')');
  const qSun = await clickAttQuick('sun', 'sun');
  check(qSun.date === attQuickInfo.exp.sun && qSun.attDate === attQuickInfo.exp.sun && qSun.sess === 'sun' && qSun.active === 'sun', '주일말씀 버튼 → 출석부 출석체크 일요일(' + attQuickInfo.exp.sun + ')');
  // 1223-08: 뒤로가기 우선순위 — 다른 탭 → 홈, 홈 1번 → 토스트·유지
  await page.evaluate(() => TG.app.go('accounting'));
  await page.waitForSelector('#accLedger');
  check(await page.evaluate(() => !document.querySelector('.modal-bg') && !document.querySelector('.sheet-bg') && !!(history.state && history.state.tgGuard)), '뒤로가기 테스트 전: 팝업 없음·가드 엔트리 존재');
  await page.evaluate(() => history.back());
  await page.waitForFunction(() => TG.ui.tab === 'home', { timeout: 4000 });
  check(await page.evaluate(() => TG.ui.tab === 'home' && document.getElementById('app').classList.contains('view-enter') && !!(history.state && history.state.tgGuard)), '팝업 없음 + 다른 탭에서 뒤로가기 → 메인 홈 이동(.view-enter·가드 유지)');
  await page.evaluate(() => history.back());
  await page.waitForFunction(() => document.getElementById('toastRoot').textContent.indexOf('뒤로가기를 한 번 더 누르면 종료됩니다.') >= 0, { timeout: 4000 });
  check(await page.evaluate(() => TG.ui.tab === 'home' && !!document.getElementById('homeAttCard') && !!(history.state && history.state.tgGuard)), '홈 첫 번째 뒤로가기 → 종료 안내 토스트·앱 유지(가드 재-push)');
  await page.evaluate(() => TG.resetGuard());

  /* ---------- 6f. 1223-09: YouTube 링크 제목 정규화 ---------- */
  console.log('\n[6f] 1223-09 YouTube 링크 제목');
  await page.evaluate(() => {
    window.__ytFetchLog = [];
    const orig = window.fetch;
    window.__origFetch = window.__origFetch || orig;
    window.fetch = function (u, o) { try { window.__ytFetchLog.push(String(u)); } catch (e) {} return orig(u, o); };
    window.__extMock = { 'noembed.com/embed?url=https%3A%2F%2Fwww.youtube.com%2Fwatch%3Fv%3D_S-AF-ZWDEk': { title: '수요 기도회 라이브' } };
    TG.missions._titleCache = {};
    TG.app.go('mission'); TG.missions.setView('mine');
  });
  await page.waitForSelector('#pieceCard');
  await click('#pieceCard');
  await page.waitForSelector('#missionSheet #pieceLink', { timeout: 6000 });
  await setVal('#pieceLink', 'https://www.youtube.com/live/_S-AF-ZWDEk?si=7umnXyZAJxyg-XJA');
  await page.waitForFunction(() => document.getElementById('pieceLinkTitle').value === '수요 기도회 라이브', { timeout: 6000 });
  const ytLog = await page.evaluate(() => window.__ytFetchLog.slice());
  results.ytFetch = ytLog;
  check(ytLog.some((u) => u.indexOf('noembed.com/embed?url=https%3A%2F%2Fwww.youtube.com%2Fwatch%3Fv%3D_S-AF-ZWDEk') >= 0), 'YouTube /live/...?si= → 표준 watch URL로 정규화해 noembed 조회');
  check(!ytLog.some((u) => u.indexOf('youtube.com/oembed') >= 0), 'CORS 없는 youtube.com/oembed 호출 없음');
  check((await page.$eval('#pieceLinkTitle', (e) => e.value)) === '수요 기도회 라이브' && (await textOf('#pieceLinkPreview')).indexOf('수요 기도회 라이브') >= 0, 'YouTube 라이브 제목 자동 입력·미리보기 표시');
  await page.evaluate(() => { window.__extMock = { 'noembed.com': { error: 'no matching providers found' } }; TG.missions._titleCache = {}; });
  await page.$eval('#pieceLinkTitle', (e) => { e.value = ''; });
  await setVal('#pieceLink', 'https://youtu.be/_S-AF-ZWDEk?si=abc');
  await page.waitForFunction(() => document.getElementById('pieceLinkTitle').placeholder.indexOf('자동 조회 안 됨') >= 0, { timeout: 6000 });
  check(await page.evaluate(() => document.getElementById('pieceLinkTitle').value === ''), '제목 조회 실패 → 빈 값 유지 + placeholder "자동 조회 안 됨 · 직접 입력 가능"');
  await click('#sheetCloseBtn');
  await page.waitForSelector('#sheetConfirm', { visible: true, timeout: 4000 });
  await click('#sheetDiscardBtn');
  await page.waitForFunction(() => !document.getElementById('missionSheet'));
  await page.evaluate(() => { TG.missions._titleCache = {}; });

  /* ---------- 6g. 1223-09: 우하단 플로팅 홈 버튼 (#fabHome) ---------- */
  console.log('\n[6g] 1223-09 플로팅 홈 버튼');
  await page.evaluate(() => TG.app.go('home'));
  await page.waitForSelector('.home-hero');
  check(await page.evaluate(() => { const f = document.getElementById('fabHome'); return !!f && f.getAttribute('aria-label') === '홈으로 이동' && getComputedStyle(f).display === 'none'; }), '홈 탭: 플로팅 홈 버튼 숨김 · aria-label="홈으로 이동"');
  await page.evaluate(() => TG.app.go('meeting'));
  await page.waitForSelector('#openMembersBtn', { timeout: 5000 });
  const fabInfo = await page.evaluate(() => {
    const f = document.getElementById('fabHome'), n = document.getElementById('bnav');
    const rf = f.getBoundingClientRect(), rn = n.getBoundingClientRect();
    return { disp: getComputedStyle(f).display, w: rf.width, h: rf.height, inView: rf.left >= 0 && rf.right <= window.innerWidth, gap: rn.top - rf.bottom, rightGap: window.innerWidth - rf.right, radius: getComputedStyle(f).borderRadius };
  });
  results.fab = fabInfo;
  check(fabInfo.disp !== 'none' && fabInfo.inView && Math.round(fabInfo.w) === Math.round(fabInfo.h) && fabInfo.radius.indexOf('50%') >= 0, '출석부 탭: 원형 플로팅 홈 버튼 표시(뷰포트 안)');
  check(fabInfo.gap > 6 && fabInfo.gap < 30 && fabInfo.rightGap > 0 && fabInfo.rightGap < 30, '플로팅 홈 버튼: 하단 탭바 위·우측 여백 (' + Math.round(fabInfo.gap) + 'px / ' + Math.round(fabInfo.rightGap) + 'px)');
  await click('#openMembersBtn');
  await page.waitForSelector('#addMemberBtn');
  check(await page.evaluate(() => getComputedStyle(document.getElementById('fabHome')).display === 'none'), '모달 열림 → 플로팅 홈 버튼 숨김');
  await click('.modal-x');
  await page.waitForFunction(() => !document.getElementById('modalRoot').innerHTML);
  await click('#fabHome');
  await page.waitForFunction(() => TG.ui.tab === 'home' && !!document.querySelector('.home-hero'), { timeout: 4000 });
  check(await page.evaluate(() => TG.ui.tab === 'home' && getComputedStyle(document.getElementById('fabHome')).display === 'none'), '플로팅 홈 클릭 → 홈 이동 · 홈에서는 숨김');
  await page.evaluate(() => { TG.app.go('accounting'); TG.missions.openWeeklyStatusSheet(); });
  await page.waitForSelector('#missionSheet #weeklyStatusTbl', { timeout: 5000 });
  check(await page.evaluate(() => getComputedStyle(document.getElementById('fabHome')).display === 'none'), '시트 열림 → 플로팅 홈 버튼 숨김');
  await page.evaluate(() => TG.missions.closeMission(true));
  await sleep(200);
  check(await page.evaluate(() => getComputedStyle(document.getElementById('fabHome')).display !== 'none'), '시트 닫힘 → 플로팅 홈 버튼 다시 표시');
  await page.evaluate(() => TG.app.fabHome());
  await page.waitForFunction(() => TG.ui.tab === 'home', { timeout: 4000 });

  /* ---------- 6g-2. 1223-14: ↑ 맨 위 · ↓ 맨 아래 빠른 이동 버튼 ---------- */
  await page.evaluate(() => { TG.app.go('mission'); TG.missions.setView('all'); });
  await page.waitForSelector('#totalFineCard');
  await page.evaluate(() => window.scrollTo(0, 0));
  const fabMini = await page.evaluate(() => {
    const t = document.getElementById('fabTop'), b = document.getElementById('fabBottom'), h = document.getElementById('fabHome'), n = document.getElementById('bnav');
    const rt = t.getBoundingClientRect(), rb = b.getBoundingClientRect(), rh = h.getBoundingClientRect(), rn = n.getBoundingClientRect();
    return { tDisp: getComputedStyle(t).display, bDisp: getComputedStyle(b).display,
      stack: Math.round(rt.right) === Math.round(rb.right) && Math.round(rb.right) === Math.round(rh.right) && rt.bottom < rb.top && rb.bottom < rh.top && rt.left >= 0 && rh.right <= window.innerWidth,
      aboveNav: rh.bottom < rn.top && rb.bottom < rn.top && rt.bottom < rn.top, sizes: [Math.round(rt.width), Math.round(rt.height), Math.round(rb.width), Math.round(rb.height)], round: getComputedStyle(t).borderRadius.indexOf('50%') >= 0, home: Math.round(rh.width), rect: [Math.round(rt.left), Math.round(rt.top), Math.round(rb.left), Math.round(rb.top), Math.round(rh.left), Math.round(rh.top)] };
  });
  results.fabMini = fabMini;
  check(fabMini.tDisp !== 'none' && fabMini.bDisp !== 'none' && fabMini.stack && fabMini.aboveNav && fabMini.round && fabMini.sizes[0] < fabMini.home, '↑ 맨 위 · ↓ 맨 아래: 홈 바로 위 세로 스택 · 홈보다 작은 원형 (' + fabMini.sizes.join('px/') + ' vs ' + fabMini.home + 'px · ' + fabMini.rect.join(',') + ')');
  await page.evaluate(() => document.getElementById('fabBottom').click());
  await page.waitForFunction(() => (window.innerHeight + window.scrollY) >= Math.max(document.documentElement.scrollHeight, document.body.scrollHeight) - 4, { timeout: 4000 });
  const atBottomY = await page.evaluate(() => window.scrollY);
  check(atBottomY > 0, '↓ 맨 아래 클릭 → 페이지 맨 아래까지 부드럽게 이동 (' + Math.round(atBottomY) + 'px)');
  await page.evaluate(() => document.getElementById('fabTop').click());
  await page.waitForFunction(() => window.scrollY <= 1, { timeout: 4000 });
  check(true, '↑ 맨 위 클릭 → 맨 위로 이동');
  await page.evaluate(() => TG.missions.openWeeklyStatusSheet());
  await page.waitForSelector('#missionSheet #weeklyStatusTbl');
  check(await page.evaluate(() => getComputedStyle(document.getElementById('fabTop')).display === 'none' && getComputedStyle(document.getElementById('fabBottom')).display === 'none'), '시트 열림 → ↑↓ 버튼 숨김');
  await page.evaluate(() => TG.missions.closeMission(true));
  await sleep(200);
  await page.evaluate(() => TG.app.go('home'));
  await page.waitForSelector('.home-hero');

  /* ---------- 6h. 1223-10: 0초 즉시 반응(낙관적) — 서버 600ms 지연 중에도 50ms 내 UI 반영 ---------- */
  console.log('\n[6h] 1223-10 0초 즉시 반응(낙관적 업데이트)');
  await page.evaluate(() => {
    if (!window.__origFetch) window.__origFetch = window.fetch;
    window.__delayWritesMs = 600;
    window.fetch = function (url, opt) {
      const m = (opt && opt.method) || 'GET';
      if (window.__delayWritesMs && String(url).indexOf('firebaseio.com') >= 0 && m !== 'GET') {
        return new Promise((res, rej) => setTimeout(() => window.__origFetch(url, opt).then(res, rej), window.__delayWritesMs));
      }
      return window.__origFetch(url, opt);
    };
  });
  await page.evaluate(() => { TG.app.go('mission'); TG.missions.setView('mine'); TG.missions.mcDate = TG.today(); TG.missions.mcMonth = TG.today().slice(0, 7); TG.missions.openMission('mcheyne'); });
  await page.waitForSelector('#missionSheet .mc-read');
  const mMeas = await page.evaluate(() => new Promise((resolve) => {
    const before = document.querySelector('.mc-read[data-idx="0"]').classList.contains('done');
    const t0 = performance.now();
    document.querySelector('#mcChk0').click();
    (function tick() {
      const row = document.querySelector('.mc-read[data-idx="0"]');
      const now = row ? row.classList.contains('done') : before;
      const el = performance.now() - t0;
      if (now !== before) resolve({ el: Math.round(el), before, after: now });
      else if (el > 2000) resolve({ el: -1, before, after: now });
      else requestAnimationFrame(tick);
    })();
  }));
  results.optimisticMission = mMeas;
  check(mMeas.el >= 0 && mMeas.el < 50 && mMeas.after === !mMeas.before, '미션 체크: 서버 600ms 지연 중에도 UI 즉시 반영 (' + mMeas.el + 'ms)');
  await sleep(850);
  await page.evaluate(() => { TG.missions.closeMission(true); TG.app.go('meeting'); TG.attendance.setView('check'); TG.attendance.setCheckDate(TG.today()); });
  await page.waitForSelector('#attMainList .att-row .att-btn.present');
  const aMeas = await page.evaluate(() => new Promise((resolve) => {
    const btn = document.querySelector('#attMainList .att-row .att-btn.present');
    const mid = btn.closest('.att-row').getAttribute('data-mid');
    const before = btn.classList.contains('on');
    const t0 = performance.now();
    btn.click();
    (function tick() {
      const b2 = document.querySelector('#attMainList .att-btn.present[data-m="' + mid + '"]');
      const now = b2 ? b2.classList.contains('on') : before;
      const el = performance.now() - t0;
      if (b2 && now !== before) resolve({ el: Math.round(el), before, after: now });
      else if (el > 2000) resolve({ el: -1, before, after: now });
      else requestAnimationFrame(tick);
    })();
  }));
  results.optimisticAttendance = aMeas;
  check(aMeas.el >= 0 && aMeas.el < 50 && aMeas.after === !aMeas.before, '출석 체크: 서버 600ms 지연 중에도 UI 즉시 반영 (' + aMeas.el + 'ms)');
  await sleep(850);
  await page.evaluate(() => { window.__delayWritesMs = 0; window.fetch = window.__origFetch; TG.app.go('home'); });
  await page.waitForSelector('.home-hero');

  /* ---------- 6i. 1223-14: 내 미션 본인 정산 입력·삭제 (0ms 낙관적) ---------- */
  console.log('\n[6i] 1223-14 본인 정산 입력');
  await page.evaluate(() => { TG.app.go('mission'); TG.missions.setView('mine'); TG.missions.periodKind = 'weekpick'; });
  await page.waitForSelector('#myFineSummaryCard');
  await page.waitForSelector('#myFineSettleBtn');
  await page.evaluate(() => window.scrollTo(0, 0));
  const settleBase = await page.evaluate(() => {
    const me = TG.auth.me(), y = TG.missions.fineYear(); const sm = TG.missions.fineYearSummary(y, me.key);
    return { y, myFine: sm.myFine, settled: sm.settled, settledTxt: document.getElementById('myFineSettled').textContent, remainTxt: document.getElementById('myFineRemain').textContent, wantRemain: TG.won(sm.remaining) };
  });
  results.settleBase = settleBase;
  check(settleBase.settled === 0 && settleBase.settledTxt === '0원' && settleBase.remainTxt === settleBase.wantRemain, '정산 전 요약 카드: 정산 완료 0원 · 미정산분 = 내 벌금 (' + settleBase.remainTxt + ')');
  await page.evaluate(() => { window.__delayWritesMs = 600; window.fetch = function (u, o) { const m = (o && o.method) || 'GET'; if (window.__delayWritesMs && String(u).indexOf('firebaseio.com') >= 0 && m !== 'GET') return new Promise((res, rej) => setTimeout(() => window.__origFetch(u, o).then(res, rej), window.__delayWritesMs)); return window.__origFetch(u, o); }; });
  const settleMeas = await page.evaluate(() => new Promise((resolve) => {
    document.getElementById('myFineSettleBtn').click();
    const amt = document.getElementById('fineSettleAmount'), dt = document.getElementById('fineSettleDate');
    const modalOpen = !!document.getElementById('fineSettleModal') && dt.value === TG.today();
    amt.value = '10,000'; amt.dispatchEvent(new Event('input', { bubbles: true }));
    dt.value = '2026-12-20'; dt.dispatchEvent(new Event('change', { bubbles: true }));
    const me = TG.auth.me(), y = TG.missions.fineYear();
    const before = TG.missions.fineSettleEntries(y, me.key).length;
    const t0 = performance.now();
    TG.missions.saveFineSettle();
    const local = TG.missions.fineSettleEntries(y, me.key).length === before + 1;
    const modalGone = !document.getElementById('modalRoot').innerHTML;
    (function tick() {
      const el = document.getElementById('myFineSettled');
      const changed = el && el.textContent === TG.won(10000);
      const ms = Math.round(performance.now() - t0);
      if (local && changed) resolve({ ms, local, modalGone, modalOpen, changed, settledTxt: el.textContent, remainTxt: document.getElementById('myFineRemain').textContent, wantRemain: TG.won(TG.missions.fineYearSummary(y, me.key).remaining) });
      else if (ms > 1500) resolve({ ms: -1, local, modalGone, modalOpen, changed, settledTxt: el ? el.textContent : '' });
      else requestAnimationFrame(tick);
    })();
  }));
  results.settleMeas = settleMeas;
  check(settleMeas.modalOpen && settleMeas.modalGone && settleMeas.local, '정산 입력 팝업(날짜 기본 오늘) → 저장 → 모달 닫힘·로컬 즉시 반영');
  check(settleMeas.ms >= 0 && settleMeas.ms < 100 && settleMeas.changed, '정산 저장: 서버 600ms 지연 중에도 카드 즉시 반영 (' + settleMeas.ms + 'ms)');
  check(settleMeas.settledTxt === '10,000원' && settleMeas.remainTxt === settleMeas.wantRemain, '요약 카드: 정산 완료 10,000원 · 미정산분 ' + settleMeas.remainTxt);
  await page.waitForFunction((y) => { const me = TG.auth.me(); const e = TG.missions.fineSettleEntries(y, me.key); return e.length === 1 && e[0].amount === 10000 && e[0].date === '2026-12-20'; }, { timeout: 4000 }, settleBase.y);
  await page.waitForFunction((y) => { const f = window.__db.together_mission_config && window.__db.together_mission_config.fineSettlements; return !!(f && f[String(y)] && f[String(y)][TG.auth.me().key]); }, { timeout: 5000 }, settleBase.y);
  await page.evaluate(() => { window.__delayWritesMs = 0; window.fetch = window.__origFetch; });
  const listTxt = await textOf('#myFineList');
  check(listTxt.indexOf('10,000원') >= 0 && listTxt.indexOf('12/20') >= 0 && await exists('.my-fine-del'), '내 정산 기록 목록: 날짜·금액·삭제 버튼');
  await shot('06f-my-fine-summary');
  await page.evaluate(() => { const b = document.querySelector('.my-fine-del'); if (b) b.click(); });
  await page.waitForSelector('#confirmOk');
  await page.evaluate(() => { window.__delayWritesMs = 600; window.fetch = function (u, o) { const m = (o && o.method) || 'GET'; if (window.__delayWritesMs && String(u).indexOf('firebaseio.com') >= 0 && m !== 'GET') return new Promise((res, rej) => setTimeout(() => window.__origFetch(u, o).then(res, rej), window.__delayWritesMs)); return window.__origFetch(u, o); }; });
  const delMeas = await page.evaluate(() => new Promise((resolve) => {
    const me = TG.auth.me(), y = TG.missions.fineYear();
    document.getElementById('confirmOk').click();
    const t0 = performance.now();
    (function tick() {
      const n = TG.missions.fineSettleEntries(y, me.key).length;
      const txt = document.getElementById('myFineSettled').textContent;
      const ms = Math.round(performance.now() - t0);
      if (n === 0 && txt === TG.won(0)) resolve({ ms, n, txt });
      else if (ms > 1500) resolve({ ms: -1, n, txt });
      else requestAnimationFrame(tick);
    })();
  }));
  results.delMeas = delMeas;
  check(delMeas.ms >= 0 && delMeas.ms < 100 && delMeas.txt === '0원', '정산 기록 삭제: 서버 지연 중에도 카드 즉시 0원 (' + delMeas.ms + 'ms)');
  await page.waitForFunction((y) => { const f = (window.__db.together_mission_config && window.__db.together_mission_config.fineSettlements) || {}; const yy = f[String(y)] || {}; const uu = yy[TG.auth.me().key] || {}; return Object.keys(uu).length === 0; }, { timeout: 5000 }, settleBase.y);
  await page.evaluate(() => { window.__delayWritesMs = 0; window.fetch = window.__origFetch; });
  check(await page.evaluate(() => TG.missions.fineSettledTotal(TG.missions.fineYear(), TG.auth.me().key) === 0), '정산 기록 삭제 → fineSettlements 경로 삭제 · 합계 0원');

  /* ---------- 7. 360×640 작은 화면 넘침 확인 ---------- */
  console.log('\n[7] 크기별 넘침 확인');
  // 360 레이아웃은 브라우저(인터넷) 상태로 검사 — 헤더 설치 아이콘 포함
  await page.evaluate(() => { TG.install.installed = false; TG.install.applyVisibility(); });
  await page.setViewport({ width: 360, height: 640, deviceScaleFactor: 2 });
  await navFit('360');
  for (const [tab, prep] of [['home', null], ['mission', () => TG.app.go('mission')], ['mission-mine', () => { TG.app.go('mission'); TG.missions.setView('mine'); }], ['mission-all', () => { TG.app.go('mission'); TG.missions.setPeriod('thisweek'); TG.missions.setView('all'); }], ['meeting', () => { TG.app.go('meeting'); TG.attendance.setView('stats'); }], ['admin-users', () => { TG.app.go('admin'); TG.admin.setView('users'); }], ['fellowship', () => TG.app.go('fellowship')], ['accounting', () => TG.app.go('accounting')], ['admin', () => { TG.app.go('admin'); TG.admin.setView('me'); }]]) {
    await page.evaluate((prepSrc) => { if (prepSrc) { eval('(' + prepSrc + ')')(); } else TG.app.go('home'); }, prep ? prep.toString() : null);
    await sleep(250);
    await overflow('360 ' + tab);
    if (tab === 'accounting') {
      const g360 = await page.evaluate(() => { const a = document.getElementById('accIncomeCol'), b = document.getElementById('accExpenseCol'); if (!a || !b) return null; const ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect(); return { side: rb.left >= ra.right - 1, sameRow: Math.abs(ra.top - rb.top) < 4, w: Math.round(ra.width) }; });
      check(!!g360 && g360.side && g360.sameRow, '360 회계 2단 좌우(수입|지출) 유지 (' + (g360 ? g360.w : 0) + 'px)');
    }
  }
  // 1223-18: 360 홈 출석 한 줄 요약·카드 구분감
  await page.evaluate(() => { TG.app.go('home'); window.scrollTo(0, 0); }); await sleep(220);
  await overflow('360 홈(1223-18)');
  await checkHomeAtt('360');
  await page.evaluate(() => { TG.app.go('meeting'); TG.attendance.setView('check'); TG.attendance.setCheckDate('2026-12-23'); }); await page.waitForSelector('#attDateRow'); await sleep(200);
  await overflow('360 출석체크(1223-18)');
  await checkAttDateRow('360', '2026-12-23', '(수)');
  // 1223-16: 360 일정 화면 — 4개 서브탭 글자 잘림 0 · 목록·달력·날짜 팝업·종류 설정 넘침 0
  await page.evaluate(() => { TG.app.go('fellowship'); TG.fellowship.setType('events'); });
  await page.waitForSelector('#evSection');
  await sleep(220);
  await overflow('360 일정');
  // 1225-52: 360px 접힌 카드 요약 체크리스트 — 카드 안 · 넘침 0
  const sumChk360 = await page.evaluate((id) => {
    const c = document.getElementById('ev-card-' + id);
    if (!c) return null;
    if (c.classList.contains('open')) c.querySelector('.ev-card-sum').click();
    const s = c.querySelector('.ev-card-sum-chk');
    const r = s ? s.getBoundingClientRect() : null, rc = c.getBoundingClientRect();
    return !!s && getComputedStyle(s).display !== 'none' && r.width > 0 && r.height > 0 && r.left >= rc.left - 1 && r.right <= rc.right + 1 && s.scrollWidth <= s.clientWidth + 1 && document.documentElement.scrollWidth <= window.innerWidth + 1;
  }, evIdY);
  check(sumChk360, '1225-52: 360 일정 접힌 카드 요약 체크리스트 표시 · 카드 안 · 가로 넘침 0');
  const segClipped360 = await page.evaluate(() => Array.from(document.querySelectorAll('.f-seg .seg-btn')).some((b) => b.scrollWidth > b.clientWidth + 1));
  check(!segClipped360, '360 교제록 4개 서브탭(일정·부서·임원·심방) 글자 잘림·넘침 0');
  await click('#evCalBtn'); await page.waitForSelector('#evCal');
  await sleep(160);
  await overflow('360 일정 달력');
  const calSq360 = await page.evaluate(() => { const c = document.querySelector('#evCal .ev-cal-cell[data-date]'); const r = c ? c.getBoundingClientRect() : null; const cal = document.getElementById('evCal'); return !!r && r.width > 30 && cal.scrollWidth <= cal.clientWidth + 1; });
  check(calSq360, '360 일정 달력: 7열 칸 유지 · 달력 내부 넘침 없음');
  await page.evaluate((id) => TG.events.openDay('2026-12-26', id), evIdY);
  await page.waitForSelector('#evDaySheet');
  await sleep(200);
  await overflow('360 일정 날짜 팝업');
  await page.evaluate(() => TG.events.closeDay());
  await click('#evCalBtn');
  await click('#evTypesBtn'); await page.waitForSelector('#evTypesModal');
  await sleep(160);
  await overflow('360 일정 종류 설정');
  await click('.modal-x'); await page.waitForFunction(() => !document.getElementById('modalRoot').innerHTML);
  await navFit('360-end');
  // 1223-13: 360 회비 납입 현황 — 표 내부 가로 스크롤 · 페이지 넘침 0 · 이름 열 고정
  await page.evaluate(() => { TG.app.go('accounting'); TG.accounting.setView('dues'); });
  await page.waitForSelector('#duesTable');
  await sleep(240);
  await overflow('360 회비 납입 현황');
  const dues360 = await page.evaluate(() => {
    const w = document.getElementById('duesWrap'), r = w.getBoundingClientRect(), sticky = document.querySelector('#duesTable .dues-name-cell');
    return { wrapScroll: w.scrollWidth > w.clientWidth, fits: r.right <= window.innerWidth + 1, stickyLeft: sticky ? Math.round(sticky.getBoundingClientRect().left) : -1 };
  });
  check(dues360.wrapScroll && dues360.fits && dues360.stickyLeft >= 0 && dues360.stickyLeft < 40, '360 회비 납입 현황: 표 내부 가로 스크롤 · 이름 열 왼쪽 고정 (' + dues360.stickyLeft + 'px)');
  // 1223-14: 360 신분 배지 잘림 없음 · 연간 벌금 요약 4칸 넘침 0 · ↑↓ 버튼 배치
  const duesBadge360 = await page.evaluate(() => Array.from(document.querySelectorAll('#duesTable .dues-badge')).map(e => ({ t: e.textContent.trim(), clipped: e.scrollWidth > e.clientWidth + 1 || e.getBoundingClientRect().right > e.closest('th').getBoundingClientRect().right + 1 })));
  check(duesBadge360.length > 0 && duesBadge360.every(b => (b.t === '직' || b.t === '비') && !b.clipped), '360 회비 납입 현황: 직/비 축약 배지 잘림 없음');
  await page.evaluate(() => { TG.app.go('accounting'); TG.accounting.setView('ledger'); });
  await sleep(200);
  const fab360 = await page.evaluate(() => {
    const f = document.getElementById('fabHome'), n = document.getElementById('bnav');
    const rf = f.getBoundingClientRect(), rn = n.getBoundingClientRect();
    return { disp: getComputedStyle(f).display, inView: rf.left >= 0 && rf.right <= window.innerWidth, gap: rn.top - rf.bottom, w: rf.width };
  });
  check(fab360.disp !== 'none' && fab360.inView && fab360.gap > 6, '360 회계 탭: 플로팅 홈 버튼 뷰포트 안·탭바 위 (간격 ' + Math.round(fab360.gap) + 'px, ' + Math.round(fab360.w) + 'px)');
  const fabMini360 = await page.evaluate(() => {
    const t = document.getElementById('fabTop'), b = document.getElementById('fabBottom'), h = document.getElementById('fabHome'), n = document.getElementById('bnav');
    const rt = t.getBoundingClientRect(), rb = b.getBoundingClientRect(), rh = h.getBoundingClientRect(), rn = n.getBoundingClientRect();
    return { inView: [rt, rb, rh].every(r => r.left >= 0 && r.right <= window.innerWidth && r.top >= 0), stack: Math.round(rt.right) === Math.round(rb.right) && Math.round(rb.right) === Math.round(rh.right) && rt.bottom < rb.top && rb.bottom < rh.top, aboveNav: rt.bottom < rn.top && rb.bottom < rn.top && rh.bottom < rn.top, sizes: [Math.round(rt.width), Math.round(rb.width), Math.round(rh.width)], gap: Math.round(rb.top - rt.bottom), rect: [Math.round(rt.left), Math.round(rt.top), Math.round(rb.left), Math.round(rb.top), Math.round(rh.left), Math.round(rh.top)] };
  });
  results.fabMini360 = fabMini360;
  check(fabMini360.inView && fabMini360.stack && fabMini360.aboveNav && fabMini360.sizes[0] < fabMini360.sizes[2], '360 ↑↓🏠 버튼: 뷰포트 안 · 홈 바로 위 세로 스택 · 홈보다 작음 (' + fabMini360.sizes.join('/') + 'px, 간격 ' + fabMini360.gap + 'px · ' + fabMini360.rect.join(',') + ')');
  await page.evaluate(() => { TG.app.go('mission'); TG.missions.setView('mine'); });
  await page.waitForSelector('#myFineGrid');
  await sleep(200);
  const grid360 = await page.evaluate(() => { const g = document.getElementById('myFineGrid'), r = g.getBoundingClientRect(); const tiles = Array.from(g.children); return { cols: getComputedStyle(g).gridTemplateColumns.split(' ').length, fits: r.left >= 0 && r.right <= window.innerWidth + 1, noClip: tiles.every(t => { const v = t.querySelector('.mfv'); return !v || v.scrollWidth <= v.clientWidth + 1; }) }; });
  check(grid360.cols === 4 && grid360.fits && grid360.noClip, '360 연간 벌금 요약 4칸: 가로 넘침·금액 잘림 0');
  // 360: 미션 팝업 시트도 가로 넘침 0
  await page.evaluate(() => { TG.app.go('mission'); TG.missions.setView('mine'); TG.missions.openMission('piece'); });
  await sleep(300);
  await overflow('360 mission-popup-piece');
  await page.evaluate(() => TG.missions.closeMission(true));
  await sleep(150);
  await page.evaluate(() => { TG.missions.openMission('mcheyne'); TG.missions.toggleCal(); });
  await sleep(300);
  await overflow('360 mission-popup-bible-cal');
  await page.evaluate(() => TG.missions.closeMission(true));
  await sleep(150);
  // 360: 맥체인 도넛 + 개역한글 본문 팝업도 가로 넘침 0
  await page.evaluate(() => { TG.missions.toggleCal(); TG.missions.openMission('mcheyne'); });
  await sleep(300);
  await overflow('360 mission-popup-bible-donut');
  await page.evaluate(() => TG.bible.openFromMcheyne(TG.today(), 0));
  await page.waitForSelector('#bibleViewer #bibleBody .bible-v', { timeout: 8000 });
  await sleep(200);
  await overflow('360 bible-viewer');
  await page.evaluate(() => { TG.bible.close(true); TG.missions.closeMission(true); });
  await sleep(200);
  // 360: 개인 출석 연간/월별 달력 모달도 가로 넘침 0
  await page.evaluate(() => { TG.app.go('meeting'); TG.attendance.setView('stats'); });
  await sleep(220);
  await page.evaluate(() => { const b = document.querySelector('#statMembersTbl .member-link'); if (b) b.click(); });
  await page.waitForSelector('#attYearGrid');
  await overflow('360 개인 출석 연간 달력');
  const y360 = await page.evaluate(() => { const mb = document.querySelector('.modal-body'), yg = document.getElementById('attYearGrid'), cd = document.getElementById('attCalCard'); const r = cd.getBoundingClientRect(); return mb.scrollWidth <= mb.clientWidth + 1 && yg.scrollWidth <= yg.clientWidth + 1 && r.right <= window.innerWidth + 1; });
  await page.evaluate(() => TG.attendance.detailSetMode('month'));
  await sleep(120);
  const m360 = await page.evaluate(() => { const mb = document.querySelector('.modal-body'), g = document.getElementById('attCalGrid'), cd = document.getElementById('attCalCard'); const r = cd.getBoundingClientRect(); return !!g && mb.scrollWidth <= mb.clientWidth + 1 && g.scrollWidth <= g.clientWidth + 1 && r.right <= window.innerWidth + 1; });
  check(y360 && m360, '360 개인 출석 연간·월별 달력 모달 내부 넘침 없음');
  await page.evaluate(() => TG.closeModal());
  await sleep(200);
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
  await page.evaluate(() => TG.app.go('home'));

  /* ---------- 7b. 1223-10: 알림 딥링크 ?tab=mission&open=prayer ---------- */
  console.log('\n[7b] 1223-10 알림 클릭 딥링크');
  const dbSnapBeforeReload = await page.evaluate(() => JSON.parse(JSON.stringify(window.__db)));
  await page.goto(base + '?tab=mission&open=prayer', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#missionSheet #prTimer', { timeout: 8000 });
  check(await page.evaluate(() => TG.ui.tab === 'mission' && TG.ui.mView === 'mine' && TG.missions.sheetKey === 'prayer' && !!document.getElementById('missionSheet')), 'URL ?tab=mission&open=prayer 진입 → 미션 탭 기도 10분 팝업 자동 열림');
  check(await page.evaluate(() => location.search === '' && history.state && history.state.tgModal === 'mission:prayer'), '딥링크 처리 후 주소창 쿼리 정리·히스토리 상태 = 기도 팝업');
  await page.evaluate(() => { TG.missions.closeMission(true); });
  await sleep(200);
  /* 7c용: 새 문서(reload)로 초기화된 mock DB(클로저와 같은 window.__db 객체)를 딥링크 이전 스냅샷으로 되돌리고 다시 로그인 */
  await page.evaluate((snap) => { const db = window.__db || {}; Object.keys(db).forEach((k) => delete db[k]); Object.assign(db, snap); try { localStorage.removeItem('together_cache'); } catch (e) {} }, dbSnapBeforeReload);
  await page.waitForSelector('.gate-card', { visible: true });
  await setVal('#loginId', 'choe'); await setVal('#loginPw', '1234'); await click('#btnLogin');
  await page.waitForSelector('#appShell', { visible: true, timeout: 8000 });
  await sleep(300);

  /* ---------- 7c. 1223-17: 모바일 컴팩트 최적화 + 태블릿(768)·PC(1280) 반응형 ---------- */
  console.log('\n[7c] 1223-17 컴팩트 최적화 · 태블릿·PC 반응형');
  const prepTab = async (src) => { await page.evaluate((s) => { eval('(' + s + ')')(); }, src.toString()); await sleep(240); };
  const duesInfo = () => page.evaluate(() => {
    const wrap = document.getElementById('duesWrap'), tbl = document.getElementById('duesTable');
    const wr = wrap.getBoundingClientRect();
    const ths = Array.from(tbl.querySelectorAll('thead th')).map(t => t.getBoundingClientRect());
    const months = ths.slice(1);
    const allVisible = months.length === 12 && months.every(r => r.left >= wr.left - 1 && r.right <= wr.right + 1 && r.width > 24);
    const lastRow = tbl.querySelector('tbody tr');
    const cells = lastRow ? Array.from(lastRow.querySelectorAll('.dues-td')).map(c => c.getBoundingClientRect()) : [];
    const cellsVisible = cells.length === 12 && cells.every(r => r.left >= wr.left - 1 && r.right <= wr.right + 1);
    return { scroll: wrap.scrollWidth > wrap.clientWidth + 1, tblScroll: tbl.scrollWidth > wrap.clientWidth + 1, months: months.length, allVisible, cellsVisible, wrapW: Math.round(wr.width), cellW: Math.round(months[0].width), pageOverflow: document.documentElement.scrollWidth > window.innerWidth + 1 };
  });
  const navWide = async (label) => {
    const info = await page.evaluate(() => { const n = document.getElementById('bnav').getBoundingClientRect(); const btns = Array.from(document.querySelectorAll('#bnav .bnav-btn')).map(b => Math.round(b.getBoundingClientRect().width)); const cs = getComputedStyle(document.getElementById('bnav')); return { w: Math.round(n.width), centerDiff: Math.round(Math.abs((n.left + n.right) / 2 - window.innerWidth / 2)), radius: cs.borderTopLeftRadius, widths: btns }; });
    results['navWide_' + label] = info;
    check(info.centerDiff <= 2 && info.w <= 900 && new Set(info.widths).size === 1, label + ' 하단 탭바: 중앙 정렬·고른 폭 (' + info.w + 'px, 버튼 ' + info.widths[0] + 'px, 반올림 ' + info.radius + ')');
  };
  const modalInfo = () => page.evaluate(() => { const b = document.querySelector('.modal-box').getBoundingClientRect(); return { w: Math.round(b.width), centerDiff: Math.round(Math.abs((b.left + b.right) / 2 - window.innerWidth / 2)), bottomGap: Math.round(window.innerHeight - b.bottom) }; });
  const sheetInfo = () => page.evaluate(() => { const b = document.querySelector('#missionSheet .sheet-box').getBoundingClientRect(); return { w: Math.round(b.width), centerDiff: Math.round(Math.abs((b.left + b.right) / 2 - window.innerWidth / 2)) }; });

  // (1) 390 모바일 컴팩트
  await page.evaluate(() => { TG.app.go('home'); window.scrollTo(0, 0); });
  await page.waitForSelector('.home-hero');
  await sleep(220);
  const compact390 = await page.evaluate(() => {
    const cs = (sel) => { const e = document.querySelector(sel); return e ? getComputedStyle(e) : null; };
    const main = cs('.app-main'), card = cs('#homeAttCard');
    const navTop = document.getElementById('bnav').getBoundingClientRect().top;
    const kids = Array.from(document.getElementById('app').children);
    const vis = kids.filter((k) => (k.getBoundingClientRect().top + 24) < navTop).length;
    const touch = ['#homeAttGo_wed', '.home-att-btn'].map((s) => { const e = document.querySelector(s); return e ? Math.round(e.getBoundingClientRect().height) : 0; });
    const homeSh = document.documentElement.scrollHeight;
    return { padLeft: parseFloat(main.paddingLeft), padTop: parseFloat(main.paddingTop), cardPad: parseFloat(card.paddingTop), cardMb: parseFloat(card.marginBottom), navTop: Math.round(navTop), visible: vis, total: kids.length, touch, homeSh };
  });
  results.compact390 = compact390;
  check(compact390.padLeft <= 10 && compact390.padTop <= 10 && compact390.cardPad <= 12 && compact390.cardMb <= 10, '390 컴팩트: .app-main 패딩 ' + compact390.padLeft + '/' + compact390.padTop + 'px · .card 패딩 ' + compact390.cardPad + 'px·하단 margin ' + compact390.cardMb + 'px');
  check(compact390.touch.every((h) => h >= 32 && h <= 40), '390 컴팩트: 홈 필터·출석체크 버튼 터치 높이 32~40px 유지 (' + compact390.touch.join('/') + 'px)');
  check(compact390.visible >= 4, '390 홈 첫 화면(스크롤 전): 카드 ' + compact390.visible + '개 보임 (전체 ' + compact390.total + ' · scrollHeight ' + compact390.homeSh + 'px)');
  // 1223-17: 홈 맨 위 다가오는 일정(2주) — 기본 접힘 1줄 슬림 바 · 탭하면 펼침 · 항목 탭 → 교제록 일정
  const upHome390 = await page.evaluate(() => {
    const card = document.getElementById('homeUpcomingEvents');
    if (!card) return null;
    const r = card.getBoundingClientRect(), att = document.getElementById('homeAttCard').getBoundingClientRect(), hero = document.querySelector('.home-hero').getBoundingClientRect();
    const sum = document.getElementById('homeUpSum'), body = document.getElementById('homeUpBody');
    return { open: card.getAttribute('data-open'), above: r.bottom <= att.top + 1 && r.top >= hero.bottom - 1, height: Math.round(r.height), txt: sum ? sum.textContent.replace(/\s+/g, ' ').trim() : '', hidden: body ? body.hidden : null, chev: (card.querySelector('.up-chev') || {}).textContent || '', rows: card.querySelectorAll('.up-row').length };
  });
  results.upHome390 = upHome390;
  check(!!upHome390 && upHome390.open === '0' && upHome390.hidden === true && upHome390.above && upHome390.height <= 48 && upHome390.txt.indexOf('다가오는 일정') >= 0 && /\d+건/.test(upHome390.txt) && upHome390.chev === '▾', '390 홈 다가오는 일정(2주): 히어로 아래·출석통계 위 접힌 1줄 슬림 바(' + (upHome390 ? upHome390.height : 0) + 'px) · ' + (upHome390 ? upHome390.txt : ''));
  await click('#homeUpSum');
  await sleep(180);
  const upOpen390 = await page.evaluate(() => {
    const card = document.getElementById('homeUpcomingEvents'), body = document.getElementById('homeUpBody');
    const rows = Array.from(card.querySelectorAll('.up-row')).map(r => ({ id: r.getAttribute('data-eid'), t: r.textContent.replace(/\s+/g, ' ').trim(), h: Math.round(r.getBoundingClientRect().height) }));
    return { open: card.getAttribute('data-open'), hidden: body.hidden, chev: (card.querySelector('.up-chev') || {}).textContent, aria: document.getElementById('homeUpSum').getAttribute('aria-expanded'), rows, more: !!document.getElementById('homeUpMore'), moreTxt: (document.getElementById('homeUpMore') || {}).textContent || '', all: !!document.getElementById('homeUpAllBtn'), bodyPad: body.scrollWidth <= body.clientWidth + 1 };
  });
  results.upOpen390 = upOpen390;
  check(upOpen390.open === '1' && upOpen390.hidden === false && upOpen390.chev === '▴' && upOpen390.aria === 'true' && upOpen390.rows.length >= 1 && upOpen390.rows.length <= 3 && upOpen390.rows[0].t.indexOf('동행부 정기 모임') >= 0 && upOpen390.rows[0].t.indexOf('오늘') >= 0 && upOpen390.all && upOpen390.bodyPad, '390 다가오는 일정 탭 → 펼침: 최대 3줄(' + upOpen390.rows.map(r => r.t).join(' / ') + ') · 일정 → 링크');
  await shot('02c-home-upcoming-open');
  const firstUpId = upOpen390.rows[0].id;
  await page.evaluate((id) => document.getElementById('homeUpEv_' + id).click(), firstUpId);
  await page.waitForFunction(() => TG.ui.tab === 'fellowship' && TG.ui.fellowshipType === 'events' && !!document.getElementById('evSection'), { timeout: 6000 });
  await sleep(200);
  const upJump = await page.evaluate((id) => { const c = document.getElementById('ev-card-' + id); return { open: !!c && c.classList.contains('open') && !c.querySelector('.ev-card-detail').hidden, flash: !!c && c.classList.contains('ev-flash') }; }, firstUpId);
  results.upJump = upJump;
  check(upJump.open, '다가오는 일정 항목 탭 → 교제록 › 일정 탭 이동 · 해당 일정 카드 펼침');
  // 다시 홈(접힘 초기화) · 0건이면 한 줄 없음 표시 확인
  await page.evaluate(() => { TG.home.upOpen = false; TG.app.go('home'); window.scrollTo(0, 0); });
  await sleep(200);
  const upEmpty = await page.evaluate(() => {
    const backup = JSON.parse(JSON.stringify(TG.data.together_events));
    TG.data.together_events = { _types: [] };
    TG.app.go('home');
    const card = document.getElementById('homeUpcomingEvents'), emp = document.getElementById('homeUpEmpty');
    const out = { has: !!emp, txt: emp ? emp.textContent.replace(/\s+/g, ' ').trim() : '', chev: !!card.querySelector('.up-chev'), body: !!document.getElementById('homeUpBody'), h: card ? Math.round(card.getBoundingClientRect().height) : 0 };
    TG.data.together_events = backup;
    TG.app.go('home');
    return out;
  });
  results.upEmpty = upEmpty;
  check(upEmpty.has && upEmpty.txt.indexOf('다가오는 일정') >= 0 && upEmpty.txt.indexOf('없음') >= 0 && !upEmpty.chev && !upEmpty.body && upEmpty.h <= 46, '390 다가오는 일정 0건: 화살표 없는 한 줄 초슬림(' + upEmpty.h + 'px) "' + upEmpty.txt + '"');
  await sleep(150);
  // 미션 탭: ↑↓🏠 가로 한 줄 · 맨 아래 스크롤 시 마지막 카드 안 가림
  await prepTab(() => { TG.app.go('mission'); TG.missions.setView('mine'); window.scrollTo(0, 0); });
  await page.waitForSelector('#missionSums');
  const fabRow390 = await page.evaluate(() => {
    const t = document.getElementById('fabTop'), b = document.getElementById('fabBottom'), f = document.getElementById('fabRefresh'), h = document.getElementById('fabHome'), n = document.getElementById('bnav');
    const rt = t.getBoundingClientRect(), rb = b.getBoundingClientRect(), rf = f.getBoundingClientRect(), rh = h.getBoundingClientRect(), rn = n.getBoundingClientRect();
    return { inView: [rt, rb, rf, rh].every(r => r.left >= 0 && r.right <= window.innerWidth && r.top >= 0), stack: Math.round(rt.right) === Math.round(rb.right) && Math.round(rb.right) === Math.round(rf.right) && Math.round(rf.right) === Math.round(rh.right) && rt.bottom < rb.top && rb.bottom < rf.top && rf.bottom < rh.top, aboveNav: rt.bottom < rn.top && rb.bottom < rn.top && rf.bottom < rn.top && rh.bottom < rn.top, gap: Math.round(rb.top - rt.bottom), gapRefresh: Math.round(rf.top - rb.bottom), gapHome: Math.round(rh.top - rf.bottom), right: Math.round(window.innerWidth - rh.right), navGap: Math.round(rn.top - rh.bottom), sizes: [Math.round(rt.width), Math.round(rb.width), Math.round(rf.width), Math.round(rh.width)], rect: [rt.left, rt.top, rb.left, rb.top, rf.left, rf.top, rh.left, rh.top] };
  });
  results.fabRow390 = fabRow390;
  check(fabRow390.inView && fabRow390.stack && fabRow390.aboveNav && fabRow390.gap === 6 && fabRow390.gapRefresh === 6 && fabRow390.gapHome === 6 && fabRow390.sizes.join('/') === '36/36/36/44' && fabRow390.right === 12, '390 ↑↓↻🏠 플로팅 버튼: 홈 바로 위 세로 스택(↑36 → ↓36 → ↻36 → 🏠44) · 간격 6px · 우측 12px (' + fabRow390.sizes.join('/') + 'px)');
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await sleep(160);
  const bottomClear = await page.evaluate(() => {
    const cards = Array.from(document.querySelectorAll('#app .card, #app .mission-sum'));
    const last = cards[cards.length - 1];
    const ft = document.getElementById('fabTop').getBoundingClientRect();
    return { lastBottom: Math.round(last.getBoundingClientRect().bottom), fabTop: Math.round(ft.top), clear: last.getBoundingClientRect().bottom <= ft.top + 1 };
  });
  results.bottomClear390 = bottomClear;
  check(bottomClear.clear, '390 맨 아래 스크롤: 마지막 카드 끝(' + bottomClear.lastBottom + 'px)이 플로팅 버튼 위(' + bottomClear.fabTop + 'px)에서 안 가림');
  await page.evaluate(() => window.scrollTo(0, 0));

  // (2) 태블릿 768×1024
  await page.setViewport({ width: 768, height: 1024, deviceScaleFactor: 1 });
  await page.evaluate(() => { TG.app.go('home'); window.scrollTo(0, 0); });
  await page.waitForSelector('.home-hero');
  await sleep(280);
  await overflow('768 홈');
  const home768 = await page.evaluate(() => {
    const app = document.getElementById('app');
    const att = document.getElementById('homeAttCard').getBoundingClientRect(), mis = document.getElementById('homeMissionCard').getBoundingClientRect();
    const r = app.getBoundingClientRect();
    return { cols: getComputedStyle(app).gridTemplateColumns.split(' ').length, side: mis.left >= att.right - 1 && Math.abs(att.top - mis.top) < 6, w: Math.round(r.width), centered: Math.abs((r.left + r.right) / 2 - window.innerWidth / 2) <= 2 };
  });
  results.home768 = home768;
  check(home768.cols === 2 && home768.side && home768.centered, '768 홈: 2열 카드 그리드(출석|미션 나란히) · 본문 ' + home768.w + 'px 중앙');
  const up768 = await page.evaluate(() => { const c = document.getElementById('homeUpcomingEvents').getBoundingClientRect(), app = document.getElementById('app').getBoundingClientRect(), att = document.getElementById('homeAttCard').getBoundingClientRect(); return { span: c.left <= app.left + 20 && c.right >= app.right - 20, above: c.bottom <= att.top + 1, h: Math.round(c.height), open: document.getElementById('homeUpcomingEvents').getAttribute('data-open') }; });
  check(up768.span && up768.above && up768.open === '0' && up768.h <= 50, '768 홈 다가오는 일정: 전체 폭 접힌 슬림 바(' + up768.h + 'px) · 출석통계 위');
  await checkHomeAtt('768');
  await navFit('768');
  await navWide('768');
  await shot('18-tablet-home');
  await prepTab(() => { TG.app.go('mission'); TG.missions.setView('mine'); });
  await page.waitForSelector('#missionSums');
  await overflow('768 미션 내 미션');
  const sums768 = await page.evaluate(() => { const g = document.getElementById('missionSums'); const cs = Array.from(g.children).map(c => c.getBoundingClientRect()); const tops = Array.from(new Set(cs.map(r => Math.round(r.top)))); return { grid: getComputedStyle(g).display, cols: getComputedStyle(g).gridTemplateColumns.split(' ').length, rows: tops.length, count: cs.length }; });
  results.sums768 = sums768;
  check(sums768.grid === 'grid' && sums768.count === 4 && sums768.cols === 2 && sums768.rows === 2, '768 미션 요약 카드 4개: 2×2 그리드');
  await shot('18b-tablet-mission-mine');
  await prepTab(() => { TG.app.go('fellowship'); TG.fellowship.setType('events'); });
  await page.waitForSelector('#evSection');
  await overflow('768 교제록 일정');
  const ev768 = await page.evaluate(() => { const l = document.getElementById('evList'); const cards = Array.from(l.querySelectorAll('.ev-card')).map(c => c.getBoundingClientRect()); const cols = getComputedStyle(l).gridTemplateColumns.split(' ').length; const firstRow = cards.filter(r => Math.abs(r.top - cards[0].top) < 4).length; return { display: getComputedStyle(l).display, cols, firstRow, count: cards.length }; });
  results.ev768 = ev768;
  check(ev768.display === 'grid' && ev768.cols === 2 && ev768.firstRow === 2, '768 일정 카드: 2열 그리드 · 한 줄에 2개 (' + ev768.count + '건)');
  await shot('18c-tablet-fellowship-events');
  await prepTab(() => { TG.app.go('meeting'); TG.attendance.setView('check'); });
  await page.waitForSelector('#attMainList .att-row');
  await overflow('768 출석체크');
  const att768 = await page.evaluate(() => { const rows = Array.from(document.querySelectorAll('#attMainList .att-row')).map(r => r.getBoundingClientRect()); const lefts = Array.from(new Set(rows.map(r => Math.round(r.left)))).sort((a, b) => a - b); return { count: rows.length, cols: lefts.length, lefts }; });
  results.att768 = att768;
  check(att768.count >= 3 && att768.cols === 2, '768 출석체크 멤버 목록: 2열 (' + att768.count + '명 · 왼쪽 x ' + att768.lefts.join(', ') + ')');
  await shot('18d-tablet-attendance');
  await prepTab(() => { TG.app.go('accounting'); TG.accounting.setView('ledger'); });
  await page.waitForSelector('#accLedger');
  await overflow('768 회계 장부');
  const ledger768 = await page.evaluate(() => { const a = document.getElementById('accIncomeCol').getBoundingClientRect(), b = document.getElementById('accExpenseCol').getBoundingClientRect(); return { side: b.left >= a.right - 1 && Math.abs(a.top - b.top) < 4, w: Math.round(a.width) }; });
  results.ledger768 = ledger768;
  check(ledger768.side && ledger768.w > 300, '768 회계 장부: 수입(좌)|지출(우) 2단 확장 (' + ledger768.w + 'px)');
  await prepTab(() => { TG.app.go('accounting'); TG.accounting.setView('dues'); });
  await page.waitForSelector('#duesTable');
  await sleep(200);
  await overflow('768 회비 납입 현황');
  const d768 = await duesInfo();
  results.dues768 = d768;
  check(!d768.scroll && !d768.tblScroll && d768.allVisible && d768.cellsVisible && !d768.pageOverflow, '768 회비 납입 현황: 가로 스크롤 없이 1~12월 전체 표시 (' + d768.months + '개월 · 월 칸 ' + d768.cellW + 'px · 표 ' + d768.wrapW + 'px)');
  await shot('18e-tablet-accounting-dues');
  await prepTab(() => { TG.app.go('admin'); TG.admin.setView('me'); });
  await overflow('768 관리 내 정보');
  const admin768 = await page.evaluate(() => { const p = document.querySelector('#app .page[data-ad="me"]'); const cards = Array.from(p.querySelectorAll(':scope > .card')).map(c => c.getBoundingClientRect()); const cols = getComputedStyle(p).gridTemplateColumns.split(' ').length; const firstRow = cards.filter(r => Math.abs(r.top - cards[0].top) < 4).length; return { cols, firstRow }; });
  check(admin768.cols === 2 && admin768.firstRow === 2, '768 관리 내 정보: 카드 2열');
  await page.evaluate(() => TG.modal('테스트', '<div style="height:120px">내용</div>'));
  await page.waitForSelector('.modal-box');
  const m768 = await modalInfo();
  results.modal768 = m768;
  check(m768.w <= 680 && m768.centerDiff <= 2 && m768.bottomGap > 10, '768 모달: 화면 끝까지 늘어나지 않는 중앙 다이얼로그 (' + m768.w + 'px)');
  await page.evaluate(() => TG.closeModal());
  await page.waitForFunction(() => !document.getElementById('modalRoot').innerHTML);
  await page.evaluate(() => TG.missions.openWeeklyStatusSheet());
  await page.waitForSelector('#missionSheet');
  await sleep(200);
  const s768 = await sheetInfo();
  results.sheet768 = s768;
  check(s768.w <= 680 && s768.centerDiff <= 2, '768 미션 시트: 중앙 다이얼로그 (' + s768.w + 'px)');
  await page.evaluate(() => TG.missions.closeMission(true));
  await sleep(180);

  // (3) PC 1280×800
  await page.setViewport({ width: 1280, height: 800, deviceScaleFactor: 1 });
  await page.evaluate(() => { TG.app.go('home'); window.scrollTo(0, 0); });
  await page.waitForSelector('.home-hero');
  await sleep(280);
  await overflow('1280 홈');
  const home1280 = await page.evaluate(() => {
    const app = document.getElementById('app');
    const r = app.getBoundingClientRect();
    const att = document.getElementById('homeAttCard').getBoundingClientRect(), mis = document.getElementById('homeMissionCard').getBoundingClientRect(), fine = document.getElementById('homeFineCard').getBoundingClientRect();
    return { cols: getComputedStyle(app).gridTemplateColumns.split(' ').length, three: att.right <= mis.left + 1 && mis.right <= fine.left + 1 && Math.abs(att.top - mis.top) < 6 && Math.abs(mis.top - fine.top) < 6, w: Math.round(r.width), centered: Math.abs((r.left + r.right) / 2 - window.innerWidth / 2) <= 2 };
  });
  results.home1280 = home1280;
  check(home1280.cols === 3 && home1280.three && home1280.centered && home1280.w <= 1180 && home1280.w >= 1000, '1280 홈: 3열 카드 그리드 · 본문 ' + home1280.w + 'px 중앙 (모바일 폭에 갇히지 않음)');
  const up1280 = await page.evaluate(() => { const c = document.getElementById('homeUpcomingEvents').getBoundingClientRect(), app = document.getElementById('app').getBoundingClientRect(), att = document.getElementById('homeAttCard').getBoundingClientRect(); return { span: c.left <= app.left + 20 && c.right >= app.right - 20, above: c.bottom <= att.top + 1, h: Math.round(c.height), open: document.getElementById('homeUpcomingEvents').getAttribute('data-open') }; });
  check(up1280.span && up1280.above && up1280.open === '0' && up1280.h <= 50, '1280 홈 다가오는 일정: 전체 폭 접힌 슬림 바(' + up1280.h + 'px) · 출석통계 위');
  await checkHomeAtt('1280');
  await navFit('1280');
  await navWide('1280');
  await shot('19-desktop-home');
  await prepTab(() => { TG.app.go('mission'); TG.missions.setView('mine'); });
  await page.waitForSelector('#missionSums');
  await overflow('1280 미션 내 미션');
  const sums1280 = await page.evaluate(() => { const g = document.getElementById('missionSums'); const cs = Array.from(g.children).map(c => c.getBoundingClientRect()); const tops = Array.from(new Set(cs.map(r => Math.round(r.top)))); return { cols: getComputedStyle(g).gridTemplateColumns.split(' ').length, rows: tops.length, count: cs.length }; });
  results.sums1280 = sums1280;
  check(sums1280.cols === 4 && sums1280.rows === 1 && sums1280.count === 4, '1280 미션 요약 카드 4개: 4열 한 줄');
  await shot('19a2-desktop-mission-mine');
  await prepTab(() => { TG.app.go('fellowship'); TG.fellowship.setType('events'); });
  await page.waitForSelector('#evSection');
  await overflow('1280 교제록 일정');
  const ev1280 = await page.evaluate(() => { const l = document.getElementById('evList'); const cards = Array.from(l.querySelectorAll('.ev-card')).map(c => c.getBoundingClientRect()); const firstRow = cards.filter(r => Math.abs(r.top - cards[0].top) < 4).length; return { cols: getComputedStyle(l).gridTemplateColumns.split(' ').length, firstRow }; });
  results.ev1280 = ev1280;
  check(ev1280.cols === 3 && ev1280.firstRow === 3, '1280 일정 카드: 3열 그리드');
  await shot('19a3-desktop-fellowship-events');
  await prepTab(() => { TG.app.go('meeting'); TG.attendance.setView('check'); });
  await page.waitForSelector('#attMainList .att-row');
  await overflow('1280 출석체크');
  const att1280 = await page.evaluate(() => Array.from(new Set(Array.from(document.querySelectorAll('#attMainList .att-row')).map(r => Math.round(r.getBoundingClientRect().left)))).length);
  check(att1280 === 2, '1280 출석체크 멤버 목록: 2열 유지');
  await prepTab(() => { TG.app.go('accounting'); TG.accounting.setView('ledger'); });
  await page.waitForSelector('#accLedger');
  await overflow('1280 회계 장부');
  await shot('19a-desktop-accounting-ledger');
  await prepTab(() => { TG.app.go('accounting'); TG.accounting.setView('dues'); });
  await page.waitForSelector('#duesTable');
  await sleep(220);
  await overflow('1280 회비 납입 현황');
  const d1280 = await duesInfo();
  results.dues1280 = d1280;
  check(!d1280.scroll && !d1280.tblScroll && d1280.allVisible && d1280.cellsVisible && !d1280.pageOverflow && d1280.cellW >= 28, '1280 회비 납입 현황: 1~12월 전체가 가로 스크롤 없이 한 화면 (' + d1280.months + '개월 · 월 칸 ' + d1280.cellW + 'px · 표 ' + d1280.wrapW + 'px)');
  await shot('19b-desktop-accounting-dues');
  await prepTab(() => { TG.app.go('admin'); TG.admin.setView('me'); });
  await overflow('1280 관리 내 정보');
  await page.evaluate(() => TG.modal('테스트', '<div style="height:120px">내용</div>'));
  await page.waitForSelector('.modal-box');
  const m1280 = await modalInfo();
  results.modal1280 = m1280;
  check(m1280.w <= 680 && m1280.centerDiff <= 2 && m1280.bottomGap > 10, '1280 모달: 중앙 다이얼로그 (' + m1280.w + 'px · 화면 끝까지 안 늘어남)');
  await page.evaluate(() => TG.closeModal());
  await page.waitForFunction(() => !document.getElementById('modalRoot').innerHTML);
  await page.evaluate(() => TG.missions.openWeeklyStatusSheet());
  await page.waitForSelector('#missionSheet');
  await sleep(200);
  const s1280 = await sheetInfo();
  results.sheet1280 = s1280;
  check(s1280.w <= 680 && s1280.centerDiff <= 2, '1280 미션 시트: 중앙 다이얼로그 (' + s1280.w + 'px)');
  await page.evaluate(() => TG.missions.closeMission(true));
  await sleep(180);
  // 1280 플로팅 버튼: 본문 오른쪽 안쪽 정렬 · 가로 한 줄
  await prepTab(() => { TG.app.go('meeting'); TG.attendance.setView('check'); window.scrollTo(0, 0); });
  const fab1280 = await page.evaluate(() => { const h = document.getElementById('fabHome').getBoundingClientRect(), main = document.getElementById('app').getBoundingClientRect(); return { inside: h.right <= main.right && (main.right - h.right) <= 30, rowInView: h.right <= window.innerWidth && h.top > 0 }; });
  check(fab1280.inside && fab1280.rowInView, '1280 플로팅 버튼: 본문 오른쪽 안쪽 정렬');
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
  await page.evaluate(() => { TG.app.go('home'); window.scrollTo(0, 0); });
  await sleep(220);

  /* ---------- 7d. 1223-22: 실제 page.reload() 후 화면 상태 전체 유지 + 미션 4개 카드 구분 색감 ---------- */
  console.log('\n[7d] 1223-22 새로고침 화면 상태 전체 유지 · 미션 4개 카드');
  /* reload 때 대체되는 mock DB(window.__db)를 localStorage 스냅샷으로 되돌려 이어서 검증 */
  await page.evaluate(() => { try { localStorage.setItem('__tg_test_db_snap', JSON.stringify(window.__db)); } catch (e) {} });
  await page.evaluateOnNewDocument(() => {
    try {
      const s = localStorage.getItem('__tg_test_db_snap');
      if (s && window.__db) {
        const o = JSON.parse(s);
        Object.keys(window.__db).forEach((k) => delete window.__db[k]);
        Object.assign(window.__db, o);
      }
    } catch (e) {}
  });

  // (1) 교제록 → 일정 → 달력 보기 → 다음 달(2027년 1월) 이동 → 스크롤 내려둔 뒤 page.reload()
  await page.evaluate(() => { TG.app.go('fellowship'); TG.fellowship.setType('events'); });
  await page.waitForSelector('#evSection');
  await click('#evCalBtn');
  await page.waitForSelector('#evCal');
  await click('#evCalNext');
  await page.waitForFunction(() => (document.getElementById('evCalLabel') || {}).textContent === '2027년 1월', { timeout: 5000 });
  const evScrollSetup = await page.evaluate(() => {
    const maxY = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
    const targetY = Math.min(300, maxY);
    window.scrollTo(0, targetY);
    const route = JSON.parse(localStorage.getItem('tg_last_route') || 'null');
    return { maxY, targetY: Math.round(window.scrollY), calLabel: (document.getElementById('evCalLabel') || {}).textContent, route };
  });
  results.evScrollSetup = evScrollSetup;
  check(evScrollSetup.calLabel === '2027년 1월' && evScrollSetup.route && evScrollSetup.route.tab === 'fellowship' && evScrollSetup.route.fellowshipType === 'events' && evScrollSetup.route.view.events.view === 'cal' && evScrollSetup.route.view.events.calYm === '2027-01', '리로드 전: 일정 달력 보기·2027년 1월·tg_last_route.view.events 저장');
  check(evScrollSetup.targetY >= 120, '달력 화면 스크롤 내림 (' + evScrollSetup.targetY + 'px / 최대 ' + evScrollSetup.maxY + 'px)');
  await sleep(260);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#evCal', { timeout: 8000 });
  await sleep(520);
  const evAfterReload = await page.evaluate(() => ({
    tab: TG.ui.tab, ft: TG.ui.fellowshipType, cal: TG.events.state.cal, ym: TG.events.calYm(),
    label: (document.getElementById('evCalLabel') || {}).textContent || '',
    scrollY: Math.round(window.scrollY), pending: TG._scrollPending,
    shell: document.getElementById('appShell').style.display !== 'none', me: (TG.auth.me() || {}).id || ''
  }));
  results.evAfterReload = evAfterReload;
  check(evAfterReload.shell && evAfterReload.tab === 'fellowship' && evAfterReload.ft === 'events' && evAfterReload.cal === true && evAfterReload.ym === '2027-01' && evAfterReload.label === '2027년 1월', 'page.reload() 후 교제록→일정·달력 보기·2027년 1월 그대로 유지');
  check(Math.abs(evAfterReload.scrollY - evScrollSetup.targetY) <= 2, 'page.reload() 후 스크롤 위치 유지 (' + evAfterReload.scrollY + 'px ≈ ' + evScrollSetup.targetY + 'px)');

  // (2) 일정 목록 보기 + 종류 필터(교회) + 검색어(예배) 새로고침 유지
  await page.evaluate(() => { TG.events.toggleCal(); TG.events.setTypeFilter('church'); TG.events.setQuery('예배'); window.scrollTo(0, 0); });
  await sleep(200);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#evSection', { timeout: 8000 });
  await sleep(480);
  const evFilterAfter = await page.evaluate(() => ({
    tab: TG.ui.tab, ft: TG.ui.fellowshipType, cal: TG.events.state.cal, typeId: TG.events.state.typeId, qState: TG.events.state.q,
    qVal: (document.getElementById('evQ') || {}).value || '', active: (document.querySelector('#evFilter .ev-chip.active') || {}).getAttribute('data-tid') || '',
    listCount: document.querySelectorAll('#evList .ev-card').length
  }));
  results.evFilterAfter = evFilterAfter;
  check(evFilterAfter.tab === 'fellowship' && evFilterAfter.ft === 'events' && evFilterAfter.cal === false && evFilterAfter.typeId === 'church' && evFilterAfter.qVal === '예배' && evFilterAfter.active === 'church', 'page.reload() 후 일정 목록 보기·종류 필터(교회)·검색어(예배) 유지');
  await page.evaluate(() => { TG.events.setTypeFilter('all'); TG.events.setQuery(''); });
  await sleep(150);

  // (3) 일정 날짜 팝업(evDaySheet) 새로고침 복원
  await page.evaluate((id) => { TG.events.openDay('2026-12-26', id); }, evIdY);
  await page.waitForSelector('#evDaySheet', { timeout: 6000 });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#evDaySheet', { timeout: 8000 });
  await sleep(400);
  const evDayAfter = await page.evaluate((id) => ({
    tab: TG.ui.tab, ft: TG.ui.fellowshipType, day: TG.events.day && TG.events.day.day, focus: TG.events.day && TG.events.day.focusId,
    title: (document.getElementById('evDayTitle') || {}).textContent || '', body: (document.getElementById('evDayBody') || {}).textContent || ''
  }), evIdY);
  results.evDayAfter = evDayAfter;
  check(evDayAfter.tab === 'fellowship' && evDayAfter.ft === 'events' && evDayAfter.day === '2026-12-26' && evDayAfter.title.indexOf('2026년 12월 26일') >= 0 && evDayAfter.body.indexOf('청년회 겨울 수련회') >= 0, 'page.reload() 후 일정 날짜 팝업(evDaySheet) 복원 — 2026-12-26 청년회 겨울 수련회');
  await page.evaluate(() => TG.events.closeDay());
  await sleep(220);

  // (4) 미션 → prayer 팝업 연 상태에서 page.reload() 후 팝업 유지
  await page.evaluate(() => { TG.app.go('mission'); TG.missions.setView('mine'); });
  await page.waitForSelector('#prayerCard');
  await click('#prayerCard');
  await page.waitForSelector('#missionSheet #prTimer', { timeout: 6000 });
  const prayerBefore = await page.evaluate(() => ({ key: TG.missions.sheetKey, tab: TG.ui.tab, mv: TG.ui.mView, ss: JSON.parse(sessionStorage.getItem('tg_open_sheet') || 'null') }));
  check(prayerBefore.key === 'prayer' && prayerBefore.tab === 'mission' && prayerBefore.mv === 'mine' && prayerBefore.ss && prayerBefore.ss.key === 'prayer', '기도 10분(prayer) 팝업 연 상태 → sessionStorage 기록');
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#missionSheet #prTimer', { timeout: 8000 });
  await sleep(450);
  const prayerAfter = await page.evaluate(() => ({ key: TG.missions.sheetKey, tab: TG.ui.tab, mv: TG.ui.mView, sheet: !!document.getElementById('missionSheet'), timer: !!document.getElementById('prTimer'), open: document.body.classList.contains('sheet-open') }));
  results.prayerAfterReload = prayerAfter;
  check(prayerAfter.tab === 'mission' && prayerAfter.mv === 'mine' && prayerAfter.key === 'prayer' && prayerAfter.sheet && prayerAfter.timer && prayerAfter.open, 'page.reload() 후 미션→내 미션·기도 10분(prayer) 팝업·타이머 유지');
  await page.evaluate(() => TG.missions.closeMission(true));
  await sleep(220);
  check(await page.evaluate(() => sessionStorage.getItem('tg_open_sheet') === null), '팝업 닫기 → 저장된 팝업 기록 삭제');

  // (5) 딥링크(?tab=meeting&subtab=stats)가 저장된 팝업보다 우선
  await page.evaluate(() => { TG.missions.openMission('prayer'); });
  await page.waitForSelector('#missionSheet', { timeout: 6000 });
  await page.goto(base + '?tab=meeting&subtab=stats', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#statRate', { timeout: 8000 });
  await sleep(400);
  const dlPriority = await page.evaluate(() => ({ tab: TG.ui.tab, av: TG.ui.aView, key: TG.missions.sheetKey, sheet: !!document.getElementById('missionSheet'), search: location.search, scrollY: Math.round(window.scrollY), ss: sessionStorage.getItem('tg_open_sheet') }));
  results.dlPriority = dlPriority;
  check(dlPriority.tab === 'meeting' && dlPriority.av === 'stats' && dlPriority.key == null && !dlPriority.sheet && dlPriority.search === '' && dlPriority.scrollY === 0, '딥링크 ?tab=meeting&subtab=stats → 저장된 기도 팝업보다 딥링크 우선 · 주소 정리 · 최상단');

  // (6) 다른 탭으로 직접 이동하면 최상단으로
  await page.evaluate(() => { window.scrollTo(0, 180); });
  await sleep(200);
  await click('.bnav-btn[data-tab="home"]');
  await page.waitForSelector('.home-hero', { timeout: 6000 });
  await sleep(260);
  const tabToTop = await page.evaluate(() => ({ tab: TG.ui.tab, scrollY: Math.round(window.scrollY), pending: TG._scrollPending }));
  check(tabToTop.tab === 'home' && tabToTop.scrollY === 0 && tabToTop.pending === false, '다른 탭으로 직접 이동 → 최상단(scrollY 0)·복원 대기 해제');

  // (7) 미션 진행률 4개 항목/카드 — 미션별 차별화된 테두리·포인트 색감 (홈 + 미션→내 미션)
  const amStyle = await page.evaluate(() => {
    const rows = Array.from(document.querySelectorAll('#homeMissionCard .mprog-row'));
    const info = rows.map((r) => {
      const c = getComputedStyle(r), ic = r.querySelector('.mprog-ico'), icc = ic ? getComputedStyle(ic) : null;
      return { k: r.getAttribute('data-mk'), blw: parseFloat(c.borderLeftWidth), blc: c.borderLeftColor, bw: parseFloat(c.borderTopWidth), bc: c.borderTopColor, bdb: c.borderBottomColor, bg: c.backgroundColor, rad: parseFloat(c.borderTopLeftRadius), ok: r.classList.contains('ok'), iconBg: icc ? icc.backgroundColor : '', badge: ic ? getComputedStyle(ic, '::after').content : '' };
    });
    return { n: rows.length, info, distinct: new Set(info.map((x) => x.blc)).size, overflow: document.documentElement.scrollWidth > window.innerWidth + 1 };
  });
  results.homeMissionStyle22 = amStyle;
  const wantMk = {
    mcheyne: { mk: 'rgb(59, 130, 246)', bd: 'rgb(147, 197, 253)', bg: 'rgb(239, 246, 255)' },
    prayer: { mk: 'rgb(99, 102, 241)', bd: 'rgb(165, 180, 252)', bg: 'rgb(238, 242, 255)' },
    piece: { mk: 'rgb(13, 148, 136)', bd: 'rgb(94, 234, 212)', bg: 'rgb(240, 253, 250)' },
    thanks: { mk: 'rgb(217, 119, 6)', bd: 'rgb(252, 211, 77)', bg: 'rgb(255, 251, 235)' }
  };
  const homeMkOk = amStyle.n === 4 && amStyle.distinct === 4 && !amStyle.overflow && amStyle.info.every((x) => wantMk[x.k] && x.blc === wantMk[x.k].mk && x.bg === wantMk[x.k].bg && x.blw === 4 && x.bw >= 1 && x.bw <= 2 && x.rad >= 8);
  check(homeMkOk, '홈 미션 진행률 4개 항목: 미션별 컬러 포인트 바 4px·매칭 테두리·연한 틴트 (' + amStyle.info.map((x) => x.k + ' ' + x.bg).join(' / ') + ')');
  const homeDoneRows = amStyle.info.filter((x) => x.ok);
  check(homeDoneRows.length >= 1 && homeDoneRows.every((x) => x.badge.indexOf('✓') >= 0 && x.iconBg === 'rgb(220, 252, 231)'), '홈 완료 미션: 초록 체크 배지(✓)·연한 완료 표시 유지 (' + homeDoneRows.length + '개)');

  await page.evaluate(() => { TG.app.go('mission'); TG.missions.setView('mine'); window.scrollTo(0, 0); });
  await page.waitForSelector('#missionSums .mission-sum');
  await sleep(180);
  const msStyle = await page.evaluate(() => {
    const cards = Array.from(document.querySelectorAll('#missionSums .mission-sum'));
    const info = cards.map((c) => {
      const cs = getComputedStyle(c), ic = c.querySelector('.msum-ico'), icc = ic ? getComputedStyle(ic) : null;
      return { k: c.getAttribute('data-k'), blw: parseFloat(cs.borderLeftWidth), blc: cs.borderLeftColor, bw: parseFloat(cs.borderTopWidth), bc: cs.borderTopColor, bg: cs.backgroundColor, rad: parseFloat(cs.borderTopLeftRadius), done: c.classList.contains('sum-done'), iconBg: icc ? icc.backgroundColor : '', badge: ic ? getComputedStyle(ic, '::after').content : '' };
    });
    return { n: cards.length, info, distinct: new Set(info.map((x) => x.blc)).size, overflow: document.documentElement.scrollWidth > window.innerWidth + 1 };
  });
  results.missionSumsStyle22 = msStyle;
  const msOk = msStyle.n === 4 && msStyle.distinct === 4 && !msStyle.overflow && msStyle.info.every((x) => wantMk[x.k] && x.blc === wantMk[x.k].mk && x.bg === wantMk[x.k].bg && x.blw === 4 && x.bw >= 1 && x.bw <= 2 && x.rad >= 10 && (!x.done || x.bc === 'rgb(134, 239, 172)'));
  check(msOk, '미션→내 미션 4개 요약 카드: 미션별 컬러 포인트 바 4px·매칭 테두리·연한 틴트 + 완료 카드 초록 테두리 (' + msStyle.info.map((x) => x.k + ' ' + (x.done ? '완료' : '미완료')).join(' / ') + ')');
  const msDoneCards = msStyle.info.filter((x) => x.done);
  check(msDoneCards.length >= 1 && msDoneCards.every((x) => x.badge.indexOf('✓') >= 0 && x.iconBg === 'rgb(220, 252, 231)'), '내 미션 완료 카드: 초록 체크 배지(✓)·완료 아이콘 틴트 (' + msDoneCards.length + '개)');
  await shot('20-mission-mine-color-cards');
  await page.evaluate(() => { TG.app.go('home'); window.scrollTo(0, 0); });
  await sleep(220);
  await shot('20a-home-mission-color-rows');
  await page.evaluate(() => { try { localStorage.removeItem('__tg_test_db_snap'); } catch (e) {} });

  /* ---------- 8. 모든 요청 경로 확인 ---------- */
  const net = await page.evaluate(() => window.__net);
  const bad = net.filter((x) => x.p.indexOf('together_') !== 0);
  check(bad.length === 0, '모든 Firebase 요청이 together_* 경로 (' + net.length + '건, church_ 0건)');
  results.netPaths = Array.from(new Set(net.map((x) => x.m + ' ' + x.p.split('/')[0])));
  results.consoleErrors = results.errors.slice();
  check(results.errors.length === 0, '콘솔 에러 0 (' + results.errors.join(' | ') + ')');

  await browser.close(); srv.close();
  const passed = results.checks.filter((c) => c.ok).length, failed = results.checks.filter((c) => !c.ok).length;
  results.summary = { passed, failed, total: results.checks.length };
  fs.writeFileSync(REPORT, JSON.stringify(results, null, 2));
  console.log('\n=== 브라우저 검증: ' + passed + ' 통과, ' + failed + ' 실패 · 스크린샷 ' + results.shots.length + '장 · 콘솔에러 ' + results.errors.length + ' ===');
  if (results.errors.length) console.log(results.errors.join('\n'));
  process.exit(failed || results.errors.length ? 1 : 0);
})().catch((e) => { console.error('브라우저 테스트 예외:', e); fs.writeFileSync(REPORT, JSON.stringify(Object.assign({ error: String(e && e.stack || e) }, results), null, 2)); process.exit(1); });
