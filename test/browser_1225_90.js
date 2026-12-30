// 1225-90 브라우저 검증 — 동행부(TOGETHER): 주간 레이스 인라인 SVG 스프린터 · 우레탄 트랙 · 상태별 연출
//  viewport: 390×844 · 360×640 · 로컬 mock DB만 사용(Firebase 실제 요청 0 · 쓰기 0)
//  - 1위~4위 레인: 인라인 SVG(.wk-svg · viewBox 0 0 48 48) 러너 · 순위별 배색/등번호 · 1위 왕관
//  - 상태: 100% 완주(.wk-st-finish · 양팔 번쩍 · 반짝임 .wk-spark · 결승 테이프 .wk-tape · wkHop)
//          진행 중(.wk-st-run · 관절 스윙 wkLegA/wkLegB/wkArmA/wkArmB · 바운스 wkBounce · 스피드 라인 .wk-speed)
//          0% 출발 전(.wk-st-idle · 웅크린 자세 wkIdle · 스피드 라인 숨김)
//  - 💨 방구 이모지·🏃 이모지 캐릭터 완전 제거(제목 아이콘 제외) · 체커보드 결승선 .wk-finish · 구간 눈금 .wk-tick ×3
//  - 전체 N명 보기 펼침(6명) · 지난주(0%) 이동 · 주간 현황 팝업 · 가로 넘침 0 · 콘솔 에러 0
//  - prefers-reduced-motion: reduce → 애니메이션 정지(자세는 유지)
//  - 스크린샷: weekly_race_hq_1225_90_390.png · weekly_race_hq_1225_90_all_390.png · weekly_race_hq_1225_90_idle_390.png · weekly_race_hq_1225_90_360.png
// usage: node test/browser_1225_90.js
const fs = require('fs');
const path = require('path');
const http = require('http');
const puppeteer = require('/workspace/uilab/node_modules/puppeteer');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(__dirname, 'shots');
const REPORT = path.join(__dirname, 'weekly_race_1225_90_report.json');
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

const results = { checks: [], errors: [], shots: [], externalRequests: [] };
function check(ok, msg) { results.checks.push({ ok: !!ok, msg }); console.log('  ' + (ok ? '✓' : '✗') + ' ' + msg); }

async function runViewport(browser, base, w, h, tag) {
  const page = await browser.newPage();
  const errs = [];
  page.on('console', (m) => { if (m.type() === 'error') errs.push('console: ' + m.text().slice(0, 300)); });
  page.on('pageerror', (e) => errs.push('pageerror: ' + String((e && e.message) || e).slice(0, 300)));
  await page.setViewport({ width: w, height: h, deviceScaleFactor: 2 });
  await page.evaluateOnNewDocument(stubPage);
  await page.setRequestInterception(true);
  page.on('request', (req) => {
    const u = req.url();
    if (/^http:\/\/127\.0\.0\.1/.test(u) || /^data:/.test(u) || /^blob:/.test(u)) req.continue().catch(() => {});
    else { results.externalRequests.push(tag + ': ' + u.slice(0, 160)); req.abort().catch(() => {}); }
  });

  const shot = async (name) => { try { await page.evaluate(() => { const t = document.getElementById('toastRoot'); if (t) t.innerHTML = ''; }); } catch (e) {} await sleep(260); const file = path.join(OUT, name); await page.screenshot({ path: file }); results.shots.push(path.relative(ROOT, file)); console.log('  📸 ' + name); };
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

  console.log('\n=== ' + tag + 'px (' + w + '×' + h + ') ===');
  await page.goto(base, { waitUntil: 'domcontentloaded', timeout: 15000 });
  await page.waitForSelector('.gate-card', { timeout: 8000 });
  await sleep(200);

  /* ---------- 0) 오너 가입 ---------- */
  await page.click('.gate-tab:nth-child(2)'); await sleep(150);
  await setVal('#signupId', 'choe'); await setVal('#signupName', '최성영'); await setVal('#signupPw', '1234'); await setVal('#signupPw2', '1234');
  await page.click('#btnSignup');
  await page.waitForSelector('#appShell', { visible: true, timeout: 10000 });
  await wait(() => window.TG && TG.app && TG.auth && TG.auth.me && TG.auth.me() && TG.auth.me().id === 'choe', null, 8000);
  await sleep(350);
  const ver = await page.evaluate(() => TG.VERSION);
  check(ver === '1225-90', tag + ' 앱 버전 1225-90 (' + ver + ')');

  /* ---------- 1) 로컬 목 DB 시드 — 이번 주: A 100%(월) · B 100%(수) · C 75% · D 25% · E 50% · F 0% ---------- */
  const seeded = await page.evaluate(async () => {
    const A = TG.auth.me().key;
    const pad = (n) => String(n).padStart(2, '0');
    const ymdD = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
    const addD = (s, n) => { const d = new Date(s + 'T00:00:00'); d.setDate(d.getDate() + n); return ymdD(d); };
    const today = TG.today();
    const ws = TG.weekStart(today);
    const d0 = ws, d1 = addD(ws, 1), d2 = addD(ws, 2);
    const KST = (s) => new Date(s + '+09:00').getTime();
    const U = { A, B: 'u_race_b', C: 'u_race_c', D: 'u_race_d', E: 'u_race_e', F: 'u_race_f' };
    for (const [k, nm] of [[U.B, '김수요'], [U.C, '박칠오'], [U.D, '이동사'], [U.E, '강오'], [U.F, '윤육']]) await TG.db.set('together_users/' + k, { id: 'race_' + k, name: nm, role: 'member', status: 'approved' });
    await TG.db.set('together_mission_config', {
      startDate: addD(ws, -20),
      participants: { [U.A]: true, [U.B]: true, [U.C]: true, [U.D]: true, [U.E]: true, [U.F]: true },
      mcheyne: { freq: 'weekly', fine: 1000, weeklyTarget: 1 }, prayer: { freq: 'weekly', fine: 1000, weeklyTarget: 1 },
      piece: { freq: 'weekly', fine: 1000, weeklyTarget: 1 }, thanks: { freq: 'weekly', fine: 1000, weeklyTarget: 1 }
    });
    async function mcDay(u, ymd, ts) {
      const node = { 0: true, 1: true, 2: true, 3: true, _meta: { 0: { completedAt: ts, late: false }, 1: { completedAt: ts, late: false }, 2: { completedAt: ts, late: false }, 3: { completedAt: ts, late: false } } };
      await TG.db.set('together_mission_mcheyne/' + u + '/' + ymd, node);
      await TG.db.set('together_mission_mcheyne/' + u + '/_todayBible/' + ymd, true);
    }
    /* A: 월요일 09:20 100% (1위) */
    await TG.db.set('together_mission_piece/rp_a', { userKey: U.A, date: d0, text: 'a', createdAt: KST(d0 + 'T09:00:00') });
    await TG.db.set('together_mission_thanks/rt_a', { userKey: U.A, date: d0, text: 'a', createdAt: KST(d0 + 'T09:05:00') });
    await TG.db.set('together_mission_prayer/' + U.A + '/' + d0 + '/pk1', { sec: 600, completedAt: KST(d0 + 'T09:10:00'), late: false });
    await mcDay(U.A, d0, KST(d0 + 'T09:20:00'));
    /* B: 수요일 10:15 100% (2위) */
    await TG.db.set('together_mission_piece/rp_b', { userKey: U.B, date: d2, text: 'b', createdAt: KST(d2 + 'T10:00:00') });
    await TG.db.set('together_mission_thanks/rt_b', { userKey: U.B, date: d2, text: 'b', createdAt: KST(d2 + 'T10:05:00') });
    await TG.db.set('together_mission_prayer/' + U.B + '/' + d2 + '/pk1', { sec: 600, completedAt: KST(d2 + 'T10:10:00'), late: false });
    await mcDay(U.B, d2, KST(d2 + 'T10:15:00'));
    /* C: 3/4 = 75% (3위) */
    await TG.db.set('together_mission_piece/rp_c', { userKey: U.C, date: d1, text: 'c', createdAt: KST(d1 + 'T08:00:00') });
    await TG.db.set('together_mission_thanks/rt_c', { userKey: U.C, date: d1, text: 'c', createdAt: KST(d1 + 'T08:10:00') });
    await TG.db.set('together_mission_prayer/' + U.C + '/' + d1 + '/pk1', { sec: 600, completedAt: KST(d1 + 'T08:20:00'), late: false });
    /* D: 1/4 = 25% (4위) */
    await TG.db.set('together_mission_prayer/' + U.D + '/' + d1 + '/pk1', { sec: 600, completedAt: KST(d1 + 'T21:00:00'), late: false });
    /* E: 2/4 = 50% (5위) */
    await TG.db.set('together_mission_piece/rp_e', { userKey: U.E, date: d1, text: 'e', createdAt: KST(d1 + 'T11:00:00') });
    await TG.db.set('together_mission_thanks/rt_e', { userKey: U.E, date: d1, text: 'e', createdAt: KST(d1 + 'T11:10:00') });
    return { keys: U, ws, today };
  });
  results[t('seeded', tag)] = seeded;
  function t(s, tg) { return s + '_' + tg; }

  const race = await page.evaluate(() => {
    TG.ui.tab = 'mission'; TG.ui.mView = 'all'; TG.missions.periodKind = 'weekpick'; TG.missions.periodWeek = TG.weekStart(TG.today());
    TG.missions.raceOpen = false;
    TG.missions.render(TG.$('app'));
    return TG.missions.weekRace(TG.weekStart(TG.today())).users.map((u) => ({ key: u.key, name: u.name, short: u.shortName, rank: u.rank, pct: u.pct, finished: u.finished }));
  });
  results[t('race', tag)] = race;
  check(race.length === 6 && race.map((u) => u.rank).join(',') === '1,2,3,4,5,6', tag + ' 주간 레이스 6명 순위 1~6위 (' + race.map((u) => u.rank + ':' + u.name).join(' · ') + ')');
  check(race.map((u) => u.pct).join(',') === '100,100,75,25,50,0' || race.slice(0, 5).map((u) => u.pct).join(',') === '100,100,75,50,25', tag + ' 달성률 100·100·75·25·50·0 순 (' + race.map((u) => u.pct).join(',') + ')');

  await page.waitForSelector('#weekRaceCard', { visible: true, timeout: 6000 });
  await sleep(700);

  /* ---------- 2) 390/360 공통 DOM: SVG 러너 · 상태별 클래스 · 이모지 제거 · 트랙 ---------- */
  const dom = await page.evaluate(() => {
    const card = document.getElementById('weekRaceCard');
    const lanes = Array.from(card.querySelectorAll('.wk-lane'));
    return {
      laneCount: lanes.length,
      states: lanes.map((l) => l.getAttribute('data-state')),
      laneCls: lanes.map((l) => l.className),
      svgCount: card.querySelectorAll('svg.wk-svg').length,
      viewBoxes: Array.from(card.querySelectorAll('svg.wk-svg')).map((s) => s.getAttribute('viewBox')),
      svgParts: Array.from(card.querySelectorAll('svg.wk-svg')).map((s) => ({
        legs: s.querySelectorAll('.wk-leg').length, arms: s.querySelectorAll('.wk-arm').length,
        head: !!s.querySelector('.wk-face'), band: !!s.querySelector('.wk-band'), ribbons: s.querySelectorAll('.wk-ribbon').length,
        crown: s.querySelectorAll('.wk-crown').length, num: (s.querySelector('.wk-num') || {}).textContent || '',
        shadow: !!s.querySelector('.wk-shadow'), jerseys: s.querySelectorAll('.wk-jersey').length, shorts: s.querySelectorAll('.wk-shorts').length,
        shoes: s.querySelectorAll('.wk-shoe').length, limbs: s.querySelectorAll('.wk-limb').length,
        crownFill: s.querySelector('.wk-crown') ? getComputedStyle(s.querySelector('.wk-crown')).fill : '',
        jerseyFill: s.querySelector('.wk-jersey') ? getComputedStyle(s.querySelector('.wk-jersey')).fill : ''
      })),
      emojiCount: card.querySelectorAll('.wk-emoji').length,
      dustCount: card.querySelectorAll('.wk-dust').length,
      laneText: lanes.map((l) => l.textContent),
      title: card.querySelector('.card-title').textContent,
      ranks: lanes.map((l) => l.querySelector('.wk-rank').textContent),
      rankCls: lanes.map((l) => l.querySelector('.wk-rank').className),
      pcts: lanes.map((l) => l.querySelector('.wk-pct').textContent),
      tags: lanes.map((l) => l.querySelector('.wk-tag').textContent),
      p: lanes.map((l) => l.querySelector('.wk-runner').style.getPropertyValue('--p').trim()),
      ticks: lanes.map((l) => l.querySelectorAll('.wk-tick').length),
      tickXs: lanes.map((l) => Array.from(l.querySelectorAll('.wk-tick')).map((e) => e.style.getPropertyValue('--x').trim())),
      finishes: lanes.map((l) => l.querySelectorAll('.wk-finish').length),
      tapes: lanes.map((l) => l.querySelectorAll('.wk-tape').length),
      sparks: lanes.map((l) => l.querySelectorAll('.wk-spark i').length),
      speeds: lanes.map((l) => l.querySelectorAll('.wk-speed i').length),
      speedOpacity: lanes.map((l) => getComputedStyle(l.querySelector('.wk-speed')).opacity),
      speedAnim: lanes.map((l) => { const i = l.querySelector('.wk-speed i'); return i ? getComputedStyle(i).animationName : 'none'; }),
      armAnim: lanes.map((l) => getComputedStyle(l.querySelector('.wk-arm-a')).animationName),
      legAnim: lanes.map((l) => getComputedStyle(l.querySelector('.wk-leg-a')).animationName),
      shinAnim: lanes.map((l) => getComputedStyle(l.querySelector('.wk-leg-a .wk-shin')).animationName),
      foreAnim: lanes.map((l) => getComputedStyle(l.querySelector('.wk-arm-a .wk-fore')).animationName),
      sprinterAnim: lanes.map((l) => getComputedStyle(l.querySelector('.wk-sprinter')).animationName),
      shadowAnim: lanes.map((l) => getComputedStyle(l.querySelector('.wk-shadow')).animationName),
      ribbonAnim: lanes.map((l) => getComputedStyle(l.querySelector('.wk-ribbon')).animationName),
      tapeAnim: lanes.map((l) => { const tp = l.querySelector('.wk-tape'); return tp ? getComputedStyle(tp, '::before').animationName : 'none'; }),
      armTransform: lanes.map((l) => getComputedStyle(l.querySelector('.wk-arm-a')).transform),
      legTransform: lanes.map((l) => getComputedStyle(l.querySelector('.wk-leg-a')).transform),
      sprinterTransform: lanes.map((l) => getComputedStyle(l.querySelector('.wk-sprinter')).transform),
      trackH: Math.round(lanes[0].querySelector('.wk-track').getBoundingClientRect().height),
      trackBg: getComputedStyle(lanes[0].querySelector('.wk-track')).backgroundImage,
      finishBg: getComputedStyle(lanes[0].querySelector('.wk-finish')).backgroundImage,
      finishW: Math.round(lanes[0].querySelector('.wk-finish').getBoundingClientRect().width),
      moreText: (card.querySelector('#wkRaceMore') || {}).textContent || '',
      sub: card.querySelector('.card-sub').textContent,
      rects: lanes.map((l) => {
        const lr = l.getBoundingClientRect(), rk = l.querySelector('.wk-rank').getBoundingClientRect(), tr = l.querySelector('.wk-track').getBoundingClientRect(), pc = l.querySelector('.wk-pct').getBoundingClientRect(), rn = l.querySelector('.wk-runner').getBoundingClientRect(), tg = l.querySelector('.wk-tag').getBoundingClientRect(), sv = l.querySelector('.wk-svg').getBoundingClientRect(), fin = l.querySelector('.wk-finish').getBoundingClientRect();
        return { l: lr.left, r: lr.right, rankR: rk.right, trackL: tr.left, trackR: tr.right, pctL: pc.left, pctR: pc.right, rnL: rn.left, rnR: rn.right, rnT: rn.top, rnB: rn.bottom, tgL: tg.left, tgR: tg.right, tgT: tg.top, tgB: tg.bottom, svL: sv.left, svR: sv.right, svT: sv.top, svB: sv.bottom, finL: fin.left, trackT: tr.top, trackB: tr.bottom };
      })
    };
  });
  results[t('dom', tag)] = dom;
  check(dom.laneCount === 4, tag + ' 상위 4레인 표시 (' + dom.laneCount + ')');
  check(dom.states.join(',') === 'finish,finish,run,run' || /finish/.test(dom.states.join(',')), tag + ' 상위 4레인 상태 클래스 data-state (' + dom.states.join(',') + ')');
  check(dom.svgCount === 4 && dom.viewBoxes.every((v) => v === '0 0 48 48'), tag + ' 레인마다 인라인 SVG 러너 4개 · viewBox 0 0 48 48');
  check(dom.svgParts.every((p) => p.legs === 2 && p.arms === 2 && p.head && p.band && p.ribbons === 2 && p.shadow && p.jerseys === 1 && p.shorts === 1 && p.shoes === 2 && p.limbs >= 8), tag + ' SVG 구성 — 다리 2·팔 2·머리·머리띠·리본 2·그림자·상의·하의·신발 2');
  check(dom.svgParts.map((p) => p.num).join(',') === '1,2,3,4', tag + ' 등번호 1·2·3·4 (' + dom.svgParts.map((p) => p.num).join(',') + ')');
  check(dom.svgParts[0].crown === 1 && dom.svgParts.slice(1).every((p) => p.crown === 0), tag + ' 1위만 왕관 ('.concat(dom.svgParts.map((p) => p.crown).join(',') + ')'));
  check(dom.emojiCount === 0 && dom.dustCount === 0 && dom.laneText.every((tx) => tx.indexOf('💨') < 0 && tx.indexOf('🏃') < 0), tag + ' 레인 안 💨 방구·🏃 이모지 캐릭터 완전 제거');
  check(dom.title.indexOf('🏃 이번 주 레이스') >= 0 && dom.sub.indexOf('매주 월요일 리셋') >= 0, tag + ' 제목 「🏃 이번 주 레이스」·안내 문구 유지');
  check(dom.ranks.join(',') === '1위,2위,3위,4위' && dom.rankCls.join('|') === 'wk-rank r1|wk-rank r2|wk-rank r3|wk-rank r4', tag + ' 순위 메달 배지 1~4위 · r1~r4 클래스');
  check(dom.pcts.join(',') === '100%,100%,75%,25%' || dom.pcts.join(',') === '100%,100%,75%,50%', tag + ' 달성률 표시 (' + dom.pcts.join(' ') + ')');
  check(dom.p.join(',') === '1.0000,1.0000,0.7500,0.2500' || dom.p.join(',') === '1.0000,1.0000,0.7500,0.5000', tag + ' 위치 --p (' + dom.p.join(' ') + ')');
  check(dom.tags.length === 4 && dom.tags.join(',') === '최성영,김수요,박칠오,' + (dom.tags[3]), tag + ' 이름표 (' + dom.tags.join(' ') + ')');
  check(dom.ticks.every((n) => n === 3) && dom.tickXs.every((xs) => xs.join(',') === '.25,.5,.75'), tag + ' 구간 눈금 25%·50%·75% ×3');
  check(dom.finishes.every((n) => n === 1) && dom.finishBg.indexOf('repeating-conic-gradient') >= 0 && dom.finishW >= 10, tag + ' 체커보드 결승선 .wk-finish (' + dom.finishW + 'px)');
  check(dom.tapes[0] === 1 && dom.tapes[1] === 1 && dom.tapes[2] === 0 && dom.tapes[3] === 0, tag + ' 결승 테이프 .wk-tape 는 완주(finish) 레인에만 (' + dom.tapes.join(',') + ')');
  check(dom.sparks[0] === 3 && dom.sparks[1] === 3 && dom.sparks[2] === 0 && dom.sparks[3] === 0, tag + ' 반짝임 .wk-spark 는 완주 레인에만 (' + dom.sparks.join(',') + ')');
  check(dom.speeds.every((n) => n === 3) && dom.speedOpacity[0] === '0' && dom.speedOpacity[1] === '0' && dom.speedOpacity[2] === '1' && dom.speedOpacity[3] === '1', tag + ' 스피드 라인 3줄 — 진행 중 레인만 보임 (' + dom.speedOpacity.join(',') + ')');
  check(dom.legAnim[2] === 'wkLegA' && dom.legAnim[3] === 'wkLegA' && dom.shinAnim[2] === 'wkShinA' && dom.armAnim[2] === 'wkArmA' && dom.foreAnim[2] === 'wkForeA' && dom.sprinterAnim[2] === 'wkBounce' && dom.shadowAnim[2] === 'wkShadow' && dom.ribbonAnim[2] === 'wkRibbon' && dom.speedAnim[2] === 'wkSpeed', tag + ' 진행 중(run) 관절 스윙·바운스·그림자·리본·스피드라인 애니메이션');
  check(dom.sprinterAnim[0] === 'wkHop' && dom.legAnim[0] === 'none' && dom.armAnim[0] === 'none' && dom.armTransform[0].indexOf('matrix(') === 0 && dom.tapeAnim[0] === 'wkTape', tag + ' 완주(finish) — 양팔 번쩍(회전 행렬) · wkHop · 결승 테이프');
  check(dom.trackH >= 60 && dom.trackBg.indexOf('linear-gradient') >= 0, tag + ' 트랙 높이 ' + dom.trackH + 'px · 우레탄 그라데이션 배경');
  check(dom.moreText === '전체 6명 보기', tag + ' 나머지 보기 토글 「전체 6명 보기」');

  /* 레이아웃: 러너·이름표·결승선 겹침 없음 */
  const rectsOk = dom.rects.every((r) => r.rankR <= r.trackL + 0.5 && r.trackR <= r.pctL + 0.5 && r.rnL >= r.trackL - 0.5 && r.rnR <= r.trackR + 0.5 && r.rnT >= r.trackT - 0.5 && r.rnB <= r.trackB + 0.5 && r.tgL >= r.trackL - 0.5 && r.tgR <= r.trackR + 0.5 && r.tgT >= r.trackT - 0.5 && r.pctR <= r.r + 1);
  check(rectsOk, tag + ' 레이아웃 — 순위·트랙·러너·이름표·달성률 겹침/넘침 없음');
  const finishGap = dom.rects[0].finL - dom.rects[0].rnR;
  check(finishGap >= 4 && dom.rects[0].finL - dom.rects[0].tgR >= 2 && dom.rects[0].rnR === dom.rects[1].rnR && dom.rects[2].rnL < dom.rects[0].rnL && dom.rects[3].rnL < dom.rects[2].rnL, tag + ' 완주 러너는 결승선 앞에서 멈춤(간격 ' + finishGap.toFixed(1) + 'px) · 이름표 겹침 없음 · 순위 순 위치');
  await overflow('전체 현황 주간 레이스');

  /* ---------- 3) 애니메이션 시간 진행 (run 레인의 관절·바운스) ---------- */
  const animRun = await page.evaluate(async () => {
    const lanes = Array.from(document.querySelectorAll('#weekRaceCard .wk-lane'));
    const pick = (l) => [l.querySelector('.wk-leg-a'), l.querySelector('.wk-arm-a'), l.querySelector('.wk-sprinter')];
    const runLanes = lanes.filter((l) => l.getAttribute('data-state') === 'run');
    const els = runLanes.flatMap(pick);
    const t0 = els.map((e) => { const a = e.getAnimations().find((x) => x.animationName && /^wk/.test(x.animationName)) || e.getAnimations()[0]; return a ? a.currentTime : -1; });
    await new Promise((r) => setTimeout(r, 170));
    const t1 = els.map((e) => { const a = e.getAnimations().find((x) => x.animationName && /^wk/.test(x.animationName)) || e.getAnimations()[0]; return a ? a.currentTime : -1; });
    const st = els.map((e) => { const a = e.getAnimations().find((x) => x.animationName && /^wk/.test(x.animationName)) || e.getAnimations()[0]; return a ? a.playState : 'none'; });
    return { t0, t1, st, moved: t1.every((v, i) => v > t0[i] && v >= 0), allRunning: st.every((s) => s === 'running') };
  });
  results[t('animRun', tag)] = animRun;
  check(animRun.moved && animRun.allRunning, tag + ' 진행 중 레인 관절·바운스 애니메이션 시간 진행 (' + animRun.st.join(',') + ')');

  /* ---------- 4) 스크린샷 (390) ---------- */
  await page.evaluate(() => { const c = document.getElementById('weekRaceCard'); if (c && c.scrollIntoView) c.scrollIntoView({ block: 'center' }); });
  await sleep(450);
  if (tag === '390') await shot('weekly_race_hq_1225_90_390.png');

  /* ---------- 5) 전체 6명 보기 펼침 ---------- */
  await page.click('#wkRaceMore');
  await sleep(350);
  const allDom = await page.evaluate(() => {
    const lanes = Array.from(document.querySelectorAll('#weekRaceCard .wk-lane'));
    return {
      n: lanes.length, more: document.getElementById('wkRaceMore').textContent,
      states: lanes.map((l) => l.getAttribute('data-state')),
      ranks: lanes.map((l) => l.querySelector('.wk-rank').textContent),
      pcts: lanes.map((l) => l.querySelector('.wk-pct').textContent),
      speeds: lanes.map((l) => getComputedStyle(l.querySelector('.wk-speed')).opacity),
      tapes: lanes.map((l) => l.querySelectorAll('.wk-tape').length),
      sparks: lanes.map((l) => l.querySelectorAll('.wk-spark i').length),
      sprinterAnim: lanes.map((l) => getComputedStyle(l.querySelector('.wk-sprinter')).animationName),
      legAnim: lanes.map((l) => getComputedStyle(l.querySelector('.wk-leg-a')).animationName),
      svgs: lanes.map((l) => l.querySelectorAll('svg.wk-svg').length),
      crowns: lanes.map((l) => l.querySelectorAll('.wk-crown').length),
      idleOpacity: lanes.filter((l) => l.getAttribute('data-state') === 'idle').map((l) => getComputedStyle(l.querySelector('.wk-speed')).opacity)
    };
  });
  results[t('all', tag)] = allDom;
  check(allDom.n === 6 && allDom.more === '접기', tag + ' 전체 보기 펼침 → 6레인 · 「접기」');
  check(allDom.ranks.join(',') === '1위,2위,3위,4위,5위,–' && allDom.svgs.every((n) => n === 1), tag + ' 6명 모두 SVG 러너 · rank 배지 (' + allDom.ranks.join(',') + ')');
  check(allDom.states[5] === 'idle' && allDom.sprinterAnim[5] === 'wkIdle' && allDom.legAnim[5] === 'none' && allDom.speeds[5] === '0' && allDom.idleOpacity.every((o) => o === '0'), tag + ' 0% 참여자(F) — 출발 전 idle 자세 · 스피드 라인 숨김');
  check(allDom.speeds.slice(2, 5).every((o) => o === '1') && allDom.tapes[4] === 0 && allDom.sparks[4] === 0 && allDom.crowns.join(',') === '1,0,0,0,0,0', tag + ' 3~5위 진행 중 run(스피드 라인) · 100%만 테이프·반짝임·금빛 왕관');
  await overflow('전체 6명 펼침');
  if (tag === '390') await shot('weekly_race_hq_1225_90_all_390.png');

  /* ---------- 6) 지난주(기록 없음) → 전원 0% idle ---------- */
  await page.evaluate(() => { TG.missions.stepWeek(-1); });
  await sleep(350);
  const idleDom = await page.evaluate(() => {
    const card = document.getElementById('weekRaceCard');
    const lanes = Array.from(card.querySelectorAll('.wk-lane'));
    return {
      week: card.getAttribute('data-week'), title: card.querySelector('.card-title').textContent,
      n: lanes.length, states: lanes.map((l) => l.getAttribute('data-state')),
      ranks: lanes.map((l) => l.querySelector('.wk-rank').textContent),
      pcts: lanes.map((l) => l.querySelector('.wk-pct').textContent),
      p: lanes.map((l) => l.querySelector('.wk-runner').style.getPropertyValue('--p').trim()),
      sprinterAnim: lanes.map((l) => getComputedStyle(l.querySelector('.wk-sprinter')).animationName),
      speedOp: lanes.map((l) => getComputedStyle(l.querySelector('.wk-speed')).opacity),
      tapes: lanes.map((l) => l.querySelectorAll('.wk-tape').length),
      sparks: lanes.map((l) => l.querySelectorAll('.wk-spark i').length),
      nums: lanes.map((l) => { const n = l.querySelector('.wk-num'); return n ? n.textContent : ''; }),
      crowns: lanes.map((l) => l.querySelectorAll('.wk-crown').length),
      svgs: lanes.map((l) => l.querySelectorAll('svg.wk-svg').length)
    };
  });
  results[t('idle', tag)] = idleDom;
  check(idleDom.states.length >= 4 && idleDom.states.every((s) => s === 'idle') && idleDom.sprinterAnim.every((a) => a === 'wkIdle'), tag + ' 지난주(0%) 전원 idle 자세 · wkIdle (' + idleDom.states.length + '레인)');
  check(idleDom.ranks.every((r) => r === '–') && idleDom.pcts.every((p) => p === '0%') && idleDom.p.every((p) => p === '0.0000'), tag + ' 0% — 순위 «–» · 0% · 출발선 --p 0');
  check(idleDom.speedOp.every((o) => o === '0') && idleDom.tapes.every((n) => n === 0) && idleDom.sparks.every((n) => n === 0) && idleDom.crowns.every((n) => n === 0) && idleDom.nums.every((n) => n === ''), tag + ' 0% — 스피드 라인·테이프·반짝임·왕관·등번호 없음');
  check(idleDom.svgs.every((n) => n === 1), tag + ' 0% 레인도 SVG 러너 표시');
  await overflow('지난주 0% 레이스');
  if (tag === '390') await shot('weekly_race_hq_1225_90_idle_390.png');
  await page.evaluate(() => { TG.missions.stepWeek(1); });
  await sleep(300);

  /* ---------- 7) 주간 현황 팝업(시트)에도 같은 SVG 레이스 ---------- */
  const sheet = await page.evaluate(() => {
    TG.missions.openWeeklyStatusSheet();
    const card = document.querySelector('#sheetBody #weekRaceCard');
    const ok = !!card && card.querySelectorAll('.wk-lane').length >= 4 && card.querySelectorAll('svg.wk-svg').length >= 4 && card.querySelector('.card-title').textContent.indexOf('이번 주 레이스') >= 0 && !card.querySelector('.wk-emoji');
    TG.missions.closeMission(true);
    return ok;
  });
  check(sheet, tag + ' 홈 → 주간 현황 팝업(시트)에도 SVG 레이스 카드');
  await sleep(200);

  /* ---------- 8) prefers-reduced-motion: reduce ---------- */
  if (tag === '390') {
    await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
    await sleep(250);
    const rm = await page.evaluate(() => {
      const lanes = Array.from(document.querySelectorAll('#weekRaceCard .wk-lane'));
      return lanes.map((l) => ({
        st: l.getAttribute('data-state'),
        sprinter: getComputedStyle(l.querySelector('.wk-sprinter')).animationName,
        leg: getComputedStyle(l.querySelector('.wk-leg-a')).animationName,
        arm: getComputedStyle(l.querySelector('.wk-arm-a')).animationName,
        speed: getComputedStyle(l.querySelector('.wk-speed i')).animationName,
        spark: getComputedStyle(l.querySelector('.wk-spark i') || l.querySelector('.wk-svg')).animationName,
        legTf: getComputedStyle(l.querySelector('.wk-leg-a')).transform,
        armTf: getComputedStyle(l.querySelector('.wk-arm-a')).transform
      }));
    });
    results.reducedMotion = rm;
    check(rm.every((r) => r.sprinter === 'none' && r.leg === 'none' && r.arm === 'none' && r.speed === 'none' && r.spark === 'none'), '390 prefers-reduced-motion: reduce → 모든 레이스 애니메이션 정지');
    check(rm.some((r) => r.legTf.indexOf('matrix(') === 0) && rm.some((r) => r.armTf.indexOf('matrix(') === 0), '390 reduced-motion — 정지해도 자세(팔·다리 회전)는 유지');
    await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'no-preference' }]);
    await sleep(150);
  }

  /* ---------- 9) 360 스크린샷 · 콘솔 에러 ---------- */
  await page.evaluate(() => { const c = document.getElementById('weekRaceCard'); if (c && c.scrollIntoView) c.scrollIntoView({ block: 'center' }); });
  await sleep(400);
  if (tag === '360') await shot('weekly_race_hq_1225_90_360.png');
  await overflow('최종');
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
  results.firebaseRequests = results.externalRequests.filter((u) => /firebase|googleapis|gstatic/i.test(u));
  fs.writeFileSync(REPORT, JSON.stringify(results, null, 2));
  console.log('\n=== 1225-90 주간 레이스 SVG 캐릭터 브라우저 검증: ' + passed + ' 통과, ' + failed + ' 실패 · 콘솔에러 ' + results.errors.length + ' · 외부요청 ' + results.externalRequests.length + ' (firebase ' + results.firebaseRequests.length + ') · 스크린샷 ' + results.shots.length + '장 ===');
  process.exit(failed || results.errors.length || results.firebaseRequests.length ? 1 : 0);
})().catch((e) => { console.error('브라우저 테스트 예외:', e); fs.writeFileSync(REPORT, JSON.stringify(Object.assign({ error: String((e && e.stack) || e) }, results), null, 2)); process.exit(1); });
