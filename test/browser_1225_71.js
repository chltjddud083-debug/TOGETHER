// 1225-71 브라우저 검증 — 동행부(TOGETHER): 주간 현황 4레인 달리기 순위 트랙
//  viewport: 390×844
//  - 로컬 목 DB에 참여자 4명 시드: A(최성영) 100% 월요일 완료=1위 · B(김수요) 100% 수요일 완료=2위 · C(박칠오) 75%=3위 · D(이동사) 25%=4위
//  - 전체 현황 탭 주간 정산표 바로 아래 #weekRaceCard 4레인 · 순위 배지 1~4위 · 이름표 · 달리는 캐릭터 · 결승선 · 달성률
//  - 결승선 도달 캐릭터도 계속 달리기(animationName wkRun · 무한 반복 · 시간 경과 확인) · 멈춤 클래스 없음
//  - 다른 주(◀ 지난주)로 이동하면 전원 0% 출발선(-), ▶ 이번 주 복귀 시 순위 그대로
//  - 가로 넘침 0 · 콘솔 에러 0 · 앱 버전 1225-71
//  - 스크린샷: weekly_race_1225_71_390.png
// usage: node test/browser_1225_71.js
const fs = require('fs');
const path = require('path');
const http = require('http');
const puppeteer = require('/workspace/uilab/node_modules/puppeteer');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(__dirname, 'shots');
const REPORT = path.join(__dirname, 'weekly_race_1225_71_report.json');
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

const results = { checks: [], errors: [], shots: [] };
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
  page.on('request', (req) => { const u = req.url(); if (/^http:\/\/127\.0\.0\.1/.test(u) || /^data:/.test(u) || /^blob:/.test(u)) req.continue().catch(() => {}); else req.abort().catch(() => {}); });

  const shot = async (name) => { try { await page.evaluate(() => { const t = document.getElementById('toastRoot'); if (t) t.innerHTML = ''; }); } catch (e) {} await sleep(280); const file = path.join(OUT, name); await page.screenshot({ path: file }); results.shots.push(path.relative(ROOT, file)); console.log('  📸 ' + name); };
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

  console.log('\n=== ' + tag + 'px ===');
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
  check(ver === '1225-71', tag + ' 앱 버전 1225-71 (' + ver + ')');
  const todayStr = await page.evaluate(() => TG.today());
  results.today = todayStr;
  check(todayStr === '2026-12-28', tag + ' 오늘 날짜 = 2026-12-28 (' + todayStr + ')');

  /* ---------- 1) 로컬 목 DB 시드 — A(월 100%) · B(수 100%) · C(75%) · D(25%) ---------- */
  const seeded = await page.evaluate(async () => {
    const A = TG.auth.me().key, B = 'u_race_b', C = 'u_race_c', D = 'u_race_d';
    const KST = (s) => new Date(s + '+09:00').getTime();
    await TG.db.set('together_users/' + B, { id: 'raceb', name: '김수요', role: 'member', status: 'approved' });
    await TG.db.set('together_users/' + C, { id: 'racec', name: '박칠오', role: 'member', status: 'approved' });
    await TG.db.set('together_users/' + D, { id: 'raced', name: '이동사', role: 'member', status: 'approved' });
    await TG.db.set('together_mission_config', {
      startDate: '2026-12-01',
      participants: { [A]: true, [B]: true, [C]: true, [D]: true },
      mcheyne: { freq: 'weekly', fine: 1000, weeklyTarget: 1 }, prayer: { freq: 'weekly', fine: 1000, weeklyTarget: 1 },
      piece: { freq: 'weekly', fine: 1000, weeklyTarget: 1 }, thanks: { freq: 'weekly', fine: 1000, weeklyTarget: 1 }
    });
    async function mcDay(u, ymd, ts) {
      const node = { 0: true, 1: true, 2: true, 3: true, _meta: { 0: { completedAt: ts, late: false }, 1: { completedAt: ts, late: false }, 2: { completedAt: ts, late: false }, 3: { completedAt: ts, late: false } } };
      await TG.db.set('together_mission_mcheyne/' + u + '/' + ymd, node);
      await TG.db.set('together_mission_mcheyne/' + u + '/_todayBible/' + ymd, true);
    }
    /* A: 월요일 09:20 100% */
    await TG.db.set('together_mission_piece/rp_a', { userKey: A, date: '2026-12-28', text: 'a', createdAt: KST('2026-12-28T09:00:00') });
    await TG.db.set('together_mission_thanks/rt_a', { userKey: A, date: '2026-12-28', text: 'a', createdAt: KST('2026-12-28T09:05:00') });
    await TG.db.set('together_mission_prayer/' + A + '/2026-12-28/pk1', { sec: 600, completedAt: KST('2026-12-28T09:10:00'), late: false });
    await mcDay(A, '2026-12-28', KST('2026-12-28T09:20:00'));
    /* B: 수요일 10:15 100% */
    await TG.db.set('together_mission_piece/rp_b', { userKey: B, date: '2026-12-30', text: 'b', createdAt: KST('2026-12-30T10:00:00') });
    await TG.db.set('together_mission_thanks/rt_b', { userKey: B, date: '2026-12-30', text: 'b', createdAt: KST('2026-12-30T10:05:00') });
    await TG.db.set('together_mission_prayer/' + B + '/2026-12-30/pk1', { sec: 600, completedAt: KST('2026-12-30T10:10:00'), late: false });
    await mcDay(B, '2026-12-30', KST('2026-12-30T10:15:00'));
    /* C: 3/4 = 75% */
    await TG.db.set('together_mission_piece/rp_c', { userKey: C, date: '2026-12-29', text: 'c', createdAt: KST('2026-12-29T08:00:00') });
    await TG.db.set('together_mission_thanks/rt_c', { userKey: C, date: '2026-12-29', text: 'c', createdAt: KST('2026-12-29T08:10:00') });
    await TG.db.set('together_mission_prayer/' + C + '/2026-12-29/pk1', { sec: 600, completedAt: KST('2026-12-29T08:20:00'), late: false });
    /* D: 1/4 = 25% */
    await TG.db.set('together_mission_prayer/' + D + '/2026-12-29/pk1', { sec: 600, completedAt: KST('2026-12-29T21:00:00'), late: false });
    return { A, B, C, D };
  });
  results.keys = seeded;
  const race = await page.evaluate(() => {
    TG.ui.tab = 'mission'; TG.ui.mView = 'all'; TG.missions.periodKind = 'weekpick'; TG.missions.periodWeek = '2026-12-28';
    TG.missions.raceOpen = false;
    TG.missions.render(TG.$('app'));
    return TG.missions.weekRace('2026-12-28').users.map((u) => ({ key: u.key, name: u.name, short: u.shortName, rank: u.rank, pct: u.pct, finished: u.finished, finishedAt: u.finishedAt }));
  });
  results.race = race;
  check(race.length === 4 && race.map((u) => u.rank).join(',') === '1,2,3,4', tag + ' 주간 레이스 4명 순위 1~4위 (' + race.map((u) => u.rank + ':' + u.name).join(' · ') + ')');
  check(race.map((u) => u.key).join(',') === [seeded.A, seeded.B, seeded.C, seeded.D].join(','), tag + ' 순서 A(최성영) > B(김수요) > C(박칠오) > D(이동사)');
  check(race.map((u) => u.pct).join(',') === '100,100,75,25', tag + ' 달성률 100% · 100% · 75% · 25% (' + race.map((u) => u.pct).join(',') + ')');
  check(race[0].finished && race[1].finished && !race[2].finished && !race[3].finished && race[0].finishedAt < race[1].finishedAt, tag + ' A(월) 먼저 도달 → B(수) · finishedAt 월요일 < 수요일');

  await page.waitForSelector('#weekRaceCard', { visible: true, timeout: 6000 });
  await sleep(700);

  /* ---------- 2) 전체 현황: 주간 정산표 바로 아래 4레인 트랙 ---------- */
  const dom = await page.evaluate(() => {
    const app = document.getElementById('app');
    const settle = document.getElementById('weekSettleCard'), card = document.getElementById('weekRaceCard');
    const sr = settle.getBoundingClientRect(), cr = card.getBoundingClientRect();
    const lanes = Array.from(card.querySelectorAll('.wk-lane'));
    const tracks = lanes.map((l) => l.querySelector('.wk-track'));
    const out = {
      htmlOrder: app.innerHTML.indexOf('id="weekSettleCard"') >= 0 && app.innerHTML.indexOf('id="weekSettleCard"') < app.innerHTML.indexOf('id="weekRaceCard"'),
      below: Math.round(cr.top - sr.bottom),
      title: card.querySelector('.card-title').textContent,
      sub: card.querySelector('.card-sub').textContent,
      foot: card.querySelector('.foot-note').textContent,
      lanes: lanes.length,
      ranks: lanes.map((l) => l.querySelector('.wk-rank').textContent),
      pcts: lanes.map((l) => l.querySelector('.wk-pct').textContent),
      tags: lanes.map((l) => l.querySelector('.wk-tag').textContent),
      flags: lanes.map((l) => l.querySelector('.wk-flag').textContent),
      p: lanes.map((l) => l.querySelector('.wk-runner').style.getPropertyValue('--p').trim()),
      finishBg: getComputedStyle(tracks[0], '::after').backgroundImage,
      finishW: getComputedStyle(tracks[0], '::after').width,
      emojiAnim: lanes.map((l) => { const e = l.querySelector('.wk-emoji'); const cs = getComputedStyle(e); return { name: cs.animationName, dur: cs.animationDuration, iter: cs.animationIterationCount, transform: cs.transform, cls: e.className }; }),
      stopCls: lanes.some((l) => /stop|pause|done/i.test(l.querySelector('.wk-emoji').className + ' ' + l.className + ' ' + l.querySelector('.wk-runner').className)),
      trackBg: getComputedStyle(tracks[0]).backgroundColor,
      trackH: Math.round(tracks[0].getBoundingClientRect().height),
      cardW: Math.round(cr.width),
      laneRects: lanes.map((l) => {
        const lr = l.getBoundingClientRect(), rk = l.querySelector('.wk-rank').getBoundingClientRect(), tr = l.querySelector('.wk-track').getBoundingClientRect(), pc = l.querySelector('.wk-pct').getBoundingClientRect(), em = l.querySelector('.wk-emoji').getBoundingClientRect(), tg = l.querySelector('.wk-tag').getBoundingClientRect();
        return { l: lr.left, r: lr.right, rankR: rk.right, trackL: tr.left, trackR: tr.right, pctL: pc.left, pctR: pc.right, emL: em.left, emR: em.right, emT: em.top, emB: em.bottom, trackT: tr.top, trackB: tr.bottom, tagL: tg.left, tagR: tg.right };
      })
    };
    return out;
  });
  results.dom = dom;
  check(dom.htmlOrder && dom.below >= 0 && dom.below < 40, tag + ' 주간 정산표 바로 아래 레이스 카드 (간격 ' + dom.below + 'px)');
  check(dom.title.indexOf('🏃 이번 주 레이스') >= 0, tag + ' 제목 「🏃 이번 주 레이스」 (' + dom.title + ')');
  check(dom.sub.indexOf('매주 월요일 리셋') >= 0 && dom.sub.indexOf('100% 먼저 도달한 순서') >= 0, tag + ' 안내 「매주 월요일 리셋 · 100% 먼저 도달한 순서」');
  check(dom.lanes === 4, tag + ' 4레인 트랙 (' + dom.lanes + '개)');
  check(dom.ranks.join(',') === '1위,2위,3위,4위', tag + ' 순위 배지 1~4위 (' + dom.ranks.join(' ') + ')');
  check(dom.pcts.join(',') === '100%,100%,75%,25%', tag + ' 달성률 100% · 100% · 75% · 25% (' + dom.pcts.join(' ') + ')');
  check(dom.tags.join(',') === '최성영,김수요,박칠오,이동사', tag + ' 이름표 최성영 · 김수요 · 박칠오 · 이동사 (' + dom.tags.join(' ') + ')');
  check(dom.flags.every((f) => f === '🏁'), tag + ' 레인마다 우측 결승선 🏁');
  check(dom.p.join(',') === '1.0000,1.0000,0.7500,0.2500', tag + ' 위치 --p 100%·100%·75%·25% (' + dom.p.join(' ') + ')');
  check(dom.finishBg.indexOf('repeating-conic-gradient') >= 0 && parseFloat(dom.finishW) >= 6, tag + ' 결승선 체크무늬 세로선 CSS (' + dom.finishW + ')');
  check(dom.emojiAnim.every((a) => a.name === 'wkRun' && a.iter === 'infinite'), tag + ' 전 레인 달리기 애니메이션 활성 (animationName=' + dom.emojiAnim.map((a) => a.name).join(',') + ' · iteration ' + dom.emojiAnim[0].iter + ')');
  check(dom.emojiAnim.every((a) => a.transform.indexOf('matrix(') === 0 && parseFloat(a.transform.slice(7)) < -0.9), tag + ' 달리기 캐릭터 좌우 반전(scaleX(-1) → matrix a≈-1) (' + dom.emojiAnim[0].transform.slice(0, 22) + '…)');
  check(!dom.stopCls, tag + ' 100% 도달자 포함 전 레인 멈춤 클래스 없음');
  check(dom.trackBg === 'rgb(241, 245, 249)', tag + ' 트랙 배경 #f1f5f9 (' + dom.trackBg + ')');
  check(dom.laneRects.every((r) => r.rankR <= r.trackL + 0.5 && r.trackR <= r.pctL + 0.5 && r.emL >= r.trackL - 0.5 && r.emR <= r.trackR + 0.5 && r.emT >= r.trackT - 0.5 && r.emB <= r.trackB + 0.5 && r.tagL >= r.trackL - 0.5 && r.tagR <= r.trackR + 0.5 && r.pctR <= r.r + 1), tag + ' 390px 레이아웃 — 순위·트랙·캐릭터·이름표·달성률 겹침/넘침 없음');
  check(dom.laneRects[0].emR <= dom.laneRects[0].trackR - 16 && dom.laneRects[0].emR >= dom.laneRects[0].trackR - 40 && dom.laneRects[0].tagR <= dom.laneRects[0].trackR - 16 && dom.laneRects[1].emR === dom.laneRects[0].emR && dom.laneRects[2].emL < dom.laneRects[0].emL && dom.laneRects[3].emL < dom.laneRects[2].emL, tag + ' 100% 캐릭터는 결승선 바로 앞에 도달(이름표·결승선 겹침 없음) · 75% · 25%는 왼쪽 순서대로');

  /* ---------- 3) 100% 도달 후에도 계속 달리는지 — 애니메이션 시간 진행 확인 ---------- */
  const animRun = await page.evaluate(async () => {
    const es = Array.from(document.querySelectorAll('#weekRaceCard .wk-emoji'));
    const t0 = es.map((e) => { const a = e.getAnimations()[0]; return a ? a.currentTime : -1; });
    await new Promise((r) => setTimeout(r, 160));
    const t1 = es.map((e) => { const a = e.getAnimations()[0]; return a ? a.currentTime : -1; });
    const st = es.map((e) => e.getAnimations()[0] ? e.getAnimations()[0].playState : 'none');
    return { t0, t1, st, moved: t1.every((v, i) => v > t0[i] && v >= 0), allRunning: st.every((s) => s === 'running') };
  });
  results.animRun = animRun;
  check(animRun.moved && animRun.allRunning, tag + ' 100% 도달자 포함 4레인 모두 애니메이션 시간 진행 중 (playState ' + animRun.st.join(',') + ' · Δ' + (animRun.t1[0] - animRun.t0[0]).toFixed(0) + 'ms)');

  /* ---------- 4) 스크린샷 (390px) ---------- */
  await page.evaluate(() => { const c = document.getElementById('weekRaceCard'); if (c && c.scrollIntoView) c.scrollIntoView({ block: 'center' }); });
  await sleep(500);
  await overflow('전체 현황 주간 레이스');
  await shot('weekly_race_1225_71_390.png');

  /* ---------- 5) 주차 이동 — 지난주는 전원 0% 출발선(–) · 이번 주 복귀 시 순위 그대로 ---------- */
  await page.evaluate(() => { TG.missions.stepWeek(-1); });
  await sleep(300);
  const prev = await page.evaluate(() => {
    const card = document.getElementById('weekRaceCard');
    const lanes = Array.from(card.querySelectorAll('.wk-lane'));
    return {
      week: card.getAttribute('data-week'), title: card.querySelector('.card-title').textContent,
      pcts: lanes.map((l) => l.querySelector('.wk-pct').textContent),
      ranks: lanes.map((l) => l.querySelector('.wk-rank').textContent),
      p: lanes.map((l) => l.querySelector('.wk-runner').style.getPropertyValue('--p').trim()),
      anim: lanes.every((l) => getComputedStyle(l.querySelector('.wk-emoji')).animationName === 'wkRun')
    };
  });
  results.prevWeek = prev;
  check(prev.week === '2026-12-21' && prev.title.indexOf('12/21 (월)~12/27 (일) 주간 레이스') >= 0, tag + ' ◀ 지난주 이동 — 주간 레이스 제목 「12/21 (월)~12/27 (일) 주간 레이스」 (' + prev.title + ')');
  check(prev.pcts.join(',') === '0%,0%,0%,0%' && prev.ranks.join(',') === '–,–,–,–' && prev.p.join(',') === '0.0000,0.0000,0.0000,0.0000', tag + ' 지난주(기록 없음) — 전원 0% 출발선 · 순위 –');
  check(prev.anim, tag + ' 0% 출발선에서도 달리기 애니메이션 유지');
  await overflow('지난주 0% 레이스');
  await page.evaluate(() => { TG.missions.stepWeek(1); });
  await sleep(300);
  const back = await page.evaluate(() => {
    const card = document.getElementById('weekRaceCard');
    const lanes = Array.from(card.querySelectorAll('.wk-lane'));
    return { week: card.getAttribute('data-week'), pcts: lanes.map((l) => l.querySelector('.wk-pct').textContent), ranks: lanes.map((l) => l.querySelector('.wk-rank').textContent) };
  });
  results.backWeek = back;
  check(back.week === '2026-12-28' && back.pcts.join(',') === '100%,100%,75%,25%' && back.ranks.join(',') === '1위,2위,3위,4위', tag + ' ▶ 이번 주 복귀 — 순위·달성률 그대로 (100·100·75·25%)');

  /* ---------- 6) 주간 현황 팝업에도 같은 레이스 카드 ---------- */
  const sheet = await page.evaluate(() => {
    TG.missions.openWeeklyStatusSheet();
    const card = document.querySelector('#sheetBody #weekRaceCard');
    const ok = !!card && card.querySelectorAll('.wk-lane').length === 4 && card.querySelector('.card-title').textContent.indexOf('이번 주 레이스') >= 0;
    TG.missions.closeMission(true);
    return ok;
  });
  check(sheet, tag + ' 홈 → 주간 현황 팝업(시트)에도 4레인 레이스 카드');
  await sleep(200);
  await overflow('주간 현황 팝업 후');

  /* ---------- 7) 콘솔 에러 ---------- */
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
    await run(browser, base);
  } finally {
    await browser.close(); srv.close();
  }
  const passed = results.checks.filter((c) => c.ok).length, failed = results.checks.filter((c) => !c.ok).length;
  results.summary = { passed, failed, total: results.checks.length };
  fs.writeFileSync(REPORT, JSON.stringify(results, null, 2));
  console.log('\n=== 1225-71 주간 순위 4레인 달리기 트랙 브라우저 검증: ' + passed + ' 통과, ' + failed + ' 실패 · 콘솔에러 ' + results.errors.length + ' · 스크린샷 ' + results.shots.length + '장 ===');
  process.exit(failed || results.errors.length ? 1 : 0);
})().catch((e) => { console.error('브라우저 테스트 예외:', e); fs.writeFileSync(REPORT, JSON.stringify(Object.assign({ error: String((e && e.stack) || e) }, results), null, 2)); process.exit(1); });
