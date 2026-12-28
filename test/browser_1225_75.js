// 1225-75 브라우저 검증 — 동행부(TOGETHER): 내용 변경 이력·항목별 부분 되돌리기·최근 50건·교제록 최종 수정 한 줄·미도달 레이스 순위
//  viewport: 390×844 · 로컬 mock DB만 사용(Firebase 실제 DB 쓰기 0)
//  1) 교제록 본문 수정 → 관리 → 변경 이력에 전→후 문장·작성자·시각·영역 필터/검색 표시
//  2) 「이 항목만 되돌리기」 → 해당 본문만 이전 값으로 복원, people/photos/다른 항목·다른 레코드 불변, action:'revert' 이력 추가
//  3) 교제록 카드 수정하기 버튼 줄 아래 「최종 수정: 이름 · 시각」 한 줄
//  4) 주간 레이스 100% 미도달 4명(80/60/40/20%) → 1~4위 배지(r1~r4), 0% → –
//  - 가로 넘침 0 · 콘솔 에러 0 · 앱 버전 1225-75
//  - 스크린샷: change_log_admin_1225_75_390.png · fellowship_last_edited_1225_75_390.png · weekly_race_ranks_1225_75_390.png
// usage: node test/browser_1225_75.js
const fs = require('fs');
const path = require('path');
const http = require('http');
const puppeteer = require('/workspace/uilab/node_modules/puppeteer');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(__dirname, 'shots');
const REPORT = path.join(__dirname, 'change_log_history_1225_75_report.json');
const CHROME = '/workspace/.cache/puppeteer/chrome/linux-160.0.8195.19/chrome-linux64/chrome';
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml' };

function serve(root) {
  return new Promise((res) => {
    const srv = http.createServer((q, r) => {
      const u = decodeURIComponent(q.url.split('?')[0]);
      const rel = u === '/' ? '/index.html' : u;
      const file = path.join(root, path.normalize(rel).replace(/^((\.\.[/\\])+)/, ''));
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
  var db = {};
  window.__db = db; window.__net = []; window.__writes = [];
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
  const shot = async (name) => {
    try { await page.evaluate(() => { const t = document.getElementById('toastRoot'); if (t) t.innerHTML = ''; }); } catch (e) {}
    await sleep(260);
    const file = path.join(OUT, name);
    await page.screenshot({ path: file });
    results.shots.push(path.relative(ROOT, file));
    console.log('  📸 ' + name);
  };
  const overflow = async (label) => {
    const r = await page.evaluate(() => {
      const boxes = Array.from(document.querySelectorAll('.modal-box, .fp-panel, .fm-card, .card')).filter(el => el.offsetParent !== null);
      const bad = boxes.map(el => ({ cls: String(el.className), sw: el.scrollWidth, cw: el.clientWidth })).filter(x => x.sw > x.cw + 1);
      return { sw: document.documentElement.scrollWidth, iw: window.innerWidth, bw: document.body.scrollWidth, bad };
    });
    check(r.sw <= r.iw + 1 && r.bw <= r.iw + 1 && r.bad.length === 0, tag + ' ' + label + ' 가로 넘침 없음 (' + r.sw + ' ≤ ' + r.iw + (r.bad.length ? ' · 내부 ' + JSON.stringify(r.bad) : '') + ')');
  };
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
  check(ver === '1225-75', tag + ' 앱 버전 1225-75 (' + ver + ')');
  const ownerKey = await page.evaluate(() => TG.auth.me().key);

  /* ---------- 로컬 mock DB 시드 (실제 Firebase 쓰기 0) ---------- */
  const seed = await page.evaluate(async (ownerKey) => {
    const photo = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9ZlZcAAAAASUVORK5CYII=';
    await TG.db.set('together_fellowship/rec75_edit', {
      type: 'officer', date: '2026-12-20', title: '동행부 임원교제', officerType: '동행부 임원교제', officerTypeId: 'dept_off',
      people: ['박예진s', '최성영b'], place: '청년부실', body: '원래 나눈 문장입니다.\n두 번째 줄도 그대로 남아요.', photos: [photo],
      author: '최성영', authorKey: ownerKey, createdAt: new Date(2026, 11, 20, 10, 0).getTime(),
      updatedAt: new Date(2026, 11, 21, 9, 30).getTime(), updatedBy: '최성영'
    });
    const users = TG.clone(window.__getPath('together_users') || {});
    const keys = ['u75_a', 'u75_b', 'u75_c', 'u75_d', 'u75_e'], names = ['가월b', '나수b', '다칠', '라일s', '마오'];
    keys.forEach((k, i) => { users[k] = { id: k, name: names[i], role: 'member', status: 'approved' }; });
    await TG.db.set('together_users', users);
    await TG.db.set('together_mission_piece', {}); await TG.db.set('together_mission_thanks', {});
    await TG.db.set('together_mission_prayer', {}); await TG.db.set('together_mission_mcheyne', {});
    const cfg = { startDate: '2026-12-01', participants: {} };
    keys.forEach(k => { cfg.participants[k] = true; });
    ['mcheyne', 'prayer', 'piece', 'thanks'].forEach(k => { cfg[k] = { freq: 'weekly', fine: 1000, weeklyTarget: 5 }; });
    await TG.db.set('together_mission_config', cfg);
    const dates = ['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31'], counts = [4, 3, 2, 1, 0];
    for (let ui = 0; ui < 4; ui++) {
      const uk = keys[ui], n = counts[ui];
      for (let i = 0; i < n; i++) {
        const dt = dates[i], ts = new Date(dt + 'T10:00:00+09:00').getTime() + i * 3600000;
        await TG.db.set('together_mission_piece/p75_' + uk + '_' + i, { userKey: uk, date: dt, text: 'x', createdAt: ts });
        await TG.db.set('together_mission_thanks/t75_' + uk + '_' + i, { userKey: uk, date: dt, text: 'x', createdAt: ts });
        await TG.db.set('together_mission_prayer/' + uk + '/' + dt + '/p1', { sec: 600, completedAt: ts, late: false });
        const node = { 0: true, 1: true, 2: true, 3: true, _meta: { 0: { completedAt: ts, late: false }, 1: { completedAt: ts, late: false }, 2: { completedAt: ts, late: false }, 3: { completedAt: ts, late: false } } };
        await TG.db.set('together_mission_mcheyne/' + uk + '/' + dt, node);
        if (TG.missions.todayBibleOf && TG.missions.todayBibleOf(dt)) await TG.db.set('together_mission_mcheyne/' + uk + '/_todayBible/' + dt, true);
      }
    }
    await TG.db.load();
    return { rec: !!TG.data.together_fellowship.rec75_edit, users: keys.every(k => !!(TG.data.together_users || {})[k]) };
  }, ownerKey);
  await sleep(350);
  check(seed.rec && seed.users, tag + ' mock DB 시드 완료 (교제록 1건·레이스 참여자 5명)');

  /* ================= 1) 교제록 카드: 수정하기 아래 최종 수정 한 줄 + 본문 수정 ================= */
  console.log('\n-- 교제록 카드 최종 수정 한 줄 · 본문 수정 --');
  await page.click('.bnav-btn[data-tab="fellowship"]'); await sleep(250);
  await page.click('.f-seg .seg-btn[data-ft="officer"]');
  await page.waitForSelector('#fList_officer .fcard[data-id="rec75_edit"]', { timeout: 6000 });
  await sleep(250);
  await page.click('#fList_officer .fcard[data-id="rec75_edit"] .fcard-sum');
  await sleep(250);
  const cardBefore = await page.evaluate(() => {
    const card = document.querySelector('#fList_officer .fcard[data-id="rec75_edit"]');
    const le = document.getElementById('fLastEdit_rec75_edit');
    const edit = document.getElementById('fEdit_rec75_edit');
    const foot = card && card.querySelector('.fcard-foot-row');
    const lr = le ? le.getBoundingClientRect() : null, er = edit ? edit.getBoundingClientRect() : null, fr = foot ? foot.getBoundingClientRect() : null;
    return {
      card: !!card, open: !!(card && card.classList.contains('open')), le: !!le, txt: le ? le.textContent : '',
      leAfterBtn: !!(lr && er && lr.top >= er.bottom - 1), leAfterFoot: !!(lr && fr && lr.top >= fr.bottom - 1),
      inDetail: !!(le && le.closest('.fcard-detail')), editBtn: edit ? edit.textContent : '',
      updatedTs: (window.__db.together_fellowship.rec75_edit || {}).updatedAt || 0
    };
  });
  const expectedLe = await page.evaluate((ts) => '최종 수정: 최성영 · ' + TG.tsFmt(ts), cardBefore.updatedTs);
  check(cardBefore.card && cardBefore.open && cardBefore.le && cardBefore.leAfterBtn && cardBefore.leAfterFoot && cardBefore.inDetail, tag + ' 교제록 카드 펼침 — 최종 수정 한 줄이 수정하기 버튼 줄 바로 아래');
  check(cardBefore.txt === expectedLe, tag + ' 최종 수정 한 줄 문구 「' + expectedLe + '」');
  if (cardBefore.le) await page.evaluate(() => { const c = document.querySelector('#fList_officer .fcard[data-id="rec75_edit"]'); if (c) c.scrollIntoView({ block: 'center' }); });
  await overflow('교제록 최종 수정 카드');
  await shot('fellowship_last_edited_1225_75_390.png');

  await page.click('#fEdit_rec75_edit');
  await wait(() => !!document.getElementById('fBody') && !!document.getElementById('fSaveBtn'), null, 6000);
  await sleep(250);
  await setVal('#fBody', '바뀐 나눔 문장입니다.\n두 번째 줄도 새로 적었어요.');
  await page.click('#fSaveBtn');
  await wait(() => {
    const r = (window.__db.together_fellowship || {}).rec75_edit || {};
    return String(r.body || '').indexOf('바뀐 나눔 문장입니다.') === 0 && !document.getElementById('fSaveBtn');
  }, null, 6000);
  await sleep(300);
  const afterSave = await page.evaluate((ownerKey) => {
    const rec = (window.__db.together_fellowship || {}).rec75_edit || {};
    const log = ((window.__db.together_change_log || {}).fellowship || {}).rec75_edit || {};
    const entries = Object.keys(log).map(k => Object.assign({ key: k }, log[k])).sort((a, b) => a.at - b.at);
    return {
      body: rec.body, people: rec.people, photos: rec.photos, title: rec.title, place: rec.place,
      n: entries.length, e: entries[0] || null, logJson: JSON.stringify(entries[0] || {}), byKey: ownerKey
    };
  }, ownerKey);
  check(afterSave.body.indexOf('바뀐 나눔 문장입니다.') === 0, tag + ' 교제록 본문 수정 저장');
  check(afterSave.n === 1 && afterSave.e && afterSave.e.action === 'update' && afterSave.e.by === '최성영' && afterSave.e.byKey === ownerKey && afterSave.e.title === '동행부 임원교제', tag + ' 변경 이력 action:update·작성자·제목 기록');
  check(afterSave.n === 1 && afterSave.e && afterSave.e.diffs.length === 1 && afterSave.e.diffs[0].field === 'body' && afterSave.e.diffs[0].label === '교제 내용' && afterSave.e.diffs[0].before === '원래 나눈 문장입니다.\n두 번째 줄도 그대로 남아요.' && afterSave.e.diffs[0].after === '바뀐 나눔 문장입니다.\n두 번째 줄도 새로 적었어요.', tag + ' 변경 이력에 본문 before→after 문장 기록');
  check(afterSave.n === 1 && typeof afterSave.e.at === 'number' && afterSave.logJson.indexOf('data:image') < 0 && afterSave.logJson.indexOf('photos') < 0, tag + ' 이력에 사진/base64 미저장 · 시각 기록');

  /* ================= 2) 관리 → 변경 이력 + 항목별 부분 되돌리기 ================= */
  console.log('\n-- 관리 › 변경 이력 · 이 항목만 되돌리기 --');
  await page.click('.bnav-btn[data-tab="admin"]'); await sleep(250);
  await page.click('.ad-seg .seg-btn[data-ad="history"]');
  await wait(() => {
    const app = document.getElementById('app');
    return !!app && !!document.getElementById('clogList') && !!document.querySelector('.clog-entry[data-record="rec75_edit"] .clog-rev') && app.textContent.indexOf('바뀐 나눔 문장입니다.') >= 0;
  }, null, 6000);
  await sleep(250);
  const histUi = await page.evaluate(() => {
    const entry = document.querySelector('.clog-entry[data-record="rec75_edit"]');
    const chips = Array.from(document.querySelectorAll('.clog-chip')).map(b => b.textContent);
    const before = entry ? entry.querySelector('.clog-before-txt') : null;
    const after = entry ? entry.querySelector('.clog-after-txt') : null;
    const rev = entry ? entry.querySelector('.clog-rev') : null;
    const meta = entry ? (entry.querySelector('.clog-meta') || {}).textContent || '' : '';
    return {
      hasTab: !!Array.from(document.querySelectorAll('.ad-seg .seg-btn')).find(b => b.textContent.indexOf('변경 이력') >= 0),
      hasSearch: !!document.getElementById('clogSearch'), chips, hasEntry: !!entry, meta,
      title: entry ? (entry.querySelector('.clog-title') || {}).textContent || '' : '',
      badge: entry ? (entry.querySelector('.clog-badge') || {}).textContent || '' : '',
      scope: entry ? (entry.querySelector('.clog-scope') || {}).textContent || '' : '',
      beforeTxt: before ? before.textContent : '', afterTxt: after ? after.textContent : '',
      beforeHasClass: !!(before && before.classList.contains('clog-before-txt')), afterHasClass: !!(after && after.classList.contains('clog-after-txt')),
      revTxt: rev ? rev.textContent : '', searchPh: (document.getElementById('clogSearch') || {}).placeholder || ''
    };
  });
  check(histUi.hasTab && histUi.hasSearch && histUi.chips.join('|') === '전체|교제록|월간교제|일정|부서원|회계', tag + ' 관리 › 변경 이력 탭 · 영역 필터 6개 · 검색칸');
  check(histUi.hasEntry && histUi.badge === '수정' && histUi.scope === '교제록' && histUi.title === '동행부 임원교제', tag + ' 이력 카드 — 수정 배지·교제록·제목');
  check(/\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(histUi.meta) && histUi.meta.indexOf('최성영') >= 0, tag + ' 이력 카드 — 작성자·YYYY-MM-DD HH:MM (' + histUi.meta + ')');
  check(histUi.beforeHasClass && histUi.afterHasClass && histUi.beforeTxt.indexOf('원래 나눈 문장입니다.') >= 0 && histUi.afterTxt.indexOf('바뀐 나눔 문장입니다.') >= 0, tag + ' 이력 카드 — 이전 문장 빨간 취소선 · 새 문장 초록 강조');
  check(histUi.revTxt.indexOf('이 항목만 되돌리기') >= 0, tag + ' 각 변경 항목 옆 「이 항목만 되돌리기」 버튼');
  await page.evaluate(() => window.scrollTo(0, 0)); await sleep(100);
  await overflow('관리 변경 이력');
  await shot('change_log_admin_1225_75_390.png');

  const writesBeforeRev = await page.evaluate(() => window.__writes.length);
  await page.click('.clog-entry[data-record="rec75_edit"] .clog-rev');
  await page.waitForSelector('#confirmOk', { visible: true, timeout: 6000 }); await sleep(150);
  const cfm = await page.evaluate(() => (document.querySelector('.confirm-msg') || {}).textContent || '');
  check(cfm.indexOf('"교제 내용"만 이전 값으로 되돌릴까요?') >= 0 && cfm.indexOf('다른 항목·사진·인원은 그대로 유지됩니다.') >= 0, tag + ' 부분 되돌리기 확인 문구');
  await page.click('#confirmOk');
  await wait(() => {
    const r = (window.__db.together_fellowship || {}).rec75_edit || {};
    const log = ((window.__db.together_change_log || {}).fellowship || {}).rec75_edit || {};
    const vals = Object.keys(log).map(k => log[k]);
    const app = document.getElementById('app');
    return String(r.body || '') === '원래 나눈 문장입니다.\n두 번째 줄도 그대로 남아요.' && vals.some(e => e && e.action === 'revert') && !!app && app.textContent.indexOf('되돌림') >= 0;
  }, null, 8000);
  await sleep(300);
  const revRes = await page.evaluate((startW) => {
    const rec = (window.__db.together_fellowship || {}).rec75_edit || {};
    const log = ((window.__db.together_change_log || {}).fellowship || {}).rec75_edit || {};
    const entries = Object.keys(log).map(k => Object.assign({ key: k }, log[k])).sort((a, b) => a.at - b.at);
    const revert = entries.find(e => e.action === 'revert') || null;
    const patches = window.__writes.slice(startW).filter(x => x.m === 'PATCH' && x.p === 'together_fellowship');
    const flat = patches.length ? patches[patches.length - 1].body : null;
    const keys = flat ? Object.keys(flat) : [];
    return {
      body: rec.body, people: rec.people, photos: rec.photos, title: rec.title, place: rec.place,
      n: entries.length, revert, patchCount: patches.length, keys,
      badKey: keys.some(k => /photos|people|title|place/.test(k)), otherRec: keys.some(k => k.indexOf('rec75_edit/') !== 0),
      appTxt: document.getElementById('app').textContent
    };
  }, writesBeforeRev);
  check(revRes.body === '원래 나눈 문장입니다.\n두 번째 줄도 그대로 남아요.', tag + ' 「이 항목만 되돌리기」 → 본문만 원래 문장으로 복원');
  check(revRes.people && revRes.people.length === 2 && revRes.people[0] === '박예진s' && revRes.people[1] === '최성영b' && revRes.photos && revRes.photos.length === 1 && revRes.photos[0].indexOf('data:image/png;base64,') === 0 && revRes.title === '동행부 임원교제' && revRes.place === '청년부실', tag + ' 되돌려도 참석자·사진·제목·장소 그대로');
  check(revRes.patchCount === 1 && revRes.keys.indexOf('rec75_edit/body') >= 0 && !revRes.badKey && !revRes.otherRec, tag + ' 되돌리기 PATCH 1회 — 이 레코드 body(+updatedAt/By)만, 사진·인원·다른 항목·다른 레코드 불변 (' + revRes.keys.join(', ') + ')');
  check(revRes.n === 2 && revRes.revert && revRes.revert.diffs.length === 1 && revRes.revert.diffs[0].field === 'body' && revRes.revert.diffs[0].before === '바뀐 나눔 문장입니다.\n두 번째 줄도 새로 적었어요.' && revRes.revert.diffs[0].after === '원래 나눈 문장입니다.\n두 번째 줄도 그대로 남아요.', tag + ' 되돌리기 후 action:revert 이력 추가');
  check(revRes.appTxt.indexOf('되돌림') >= 0 && revRes.appTxt.indexOf('원래 나눈 문장입니다.') >= 0, tag + ' 관리 탭 이력 새로고침에 되돌림 이력 표시');

  /* ================= 3) 주간 레이스: 100% 미도달 4명 1~4위 + 0% – ================= */
  console.log('\n-- 주간 레이스 1~4위 (100% 미도달) --');
  await page.evaluate(() => {
    TG.today = () => '2026-12-30';
    TG.ui.tab = 'mission'; TG.ui.mView = 'all';
    TG.missions.periodKind = 'weekpick'; TG.missions.periodWeek = '2026-12-28';
    TG.missions.raceOpen = false;
    if (TG.missions.sheetKey) TG.missions.closeMission(true);
    TG.missions.render(document.getElementById('app'));
  });
  await page.waitForSelector('#weekRaceCard', { timeout: 6000 }); await sleep(300);
  const raceUi = await page.evaluate(() => {
    const card = document.getElementById('weekRaceCard');
    if (card) card.scrollIntoView({ block: 'center' });
    const lanes = Array.from(document.querySelectorAll('#weekRaceCard .wk-lane'));
    return {
      n: lanes.length,
      ranks: lanes.map(l => (l.querySelector('.wk-rank') || {}).textContent || ''),
      rankCls: lanes.map(l => (l.querySelector('.wk-rank') || {}).className || ''),
      pcts: lanes.map(l => (l.querySelector('.wk-pct') || {}).textContent || ''),
      finished: lanes.map(l => l.getAttribute('data-finished')),
      fullCls: lanes.map(l => (l.querySelector('.wk-pct') || {}).className || ''),
      sub: card ? (card.querySelector('.card-sub') || {}).textContent || '' : '',
      foot: card ? (card.querySelector('.foot-note') || {}).textContent || '' : '',
      card: !!card
    };
  });
  check(raceUi.card && raceUi.n === 4, tag + ' 주간 레이스 4레인 표시');
  check(raceUi.finished.join('|') === '0|0|0|0' && raceUi.pcts.join('|') === '80%|60%|40%|20%', tag + ' 100% 미도달 4명 달성률 80%·60%·40%·20% (finished=false)');
  check(raceUi.ranks.join('|') === '1위|2위|3위|4위' && raceUi.rankCls.join('|') === 'wk-rank r1|wk-rank r2|wk-rank r3|wk-rank r4', tag + ' 미도달 4명에게 1위~4위 배지 · r1~r4 스타일 클래스');
  check(raceUi.sub.indexOf('100% 먼저 도달한 순서 · 미도달 시 달성률 순') >= 0 && raceUi.foot.indexOf('100% 먼저 도달한 순서 · 미도달 시 달성률 순') >= 0, tag + ' 부제·각주 — 「100% 먼저 도달한 순서 · 미도달 시 달성률 순」');
  await overflow('주간 레이스 1~4위');
  await shot('weekly_race_ranks_1225_75_390.png');
  const raceZero = await page.evaluate(() => {
    TG.missions.raceOpen = true;
    TG.missions.render(document.getElementById('app'));
    const lanes = Array.from(document.querySelectorAll('#weekRaceCard .wk-lane'));
    return {
      n: lanes.length,
      ranks: lanes.map(l => (l.querySelector('.wk-rank') || {}).textContent || ''),
      lastCls: lanes.length ? (lanes[lanes.length - 1].querySelector('.wk-rank') || {}).className || '' : ''
    };
  });
  check(raceZero.n === 5 && raceZero.ranks.join('|') === '1위|2위|3위|4위|–' && raceZero.lastCls === 'wk-rank none', tag + ' 0% 참여자는 순위 대신 – (.wk-rank.none)');

  /* ---------- 최종: 콘솔 에러 0 ---------- */
  check(errs.length === 0, tag + ' 콘솔 에러 0' + (errs.length ? ' — ' + errs.slice(0, 3).join(' | ') : ''));
  results.errors = errs;
  await page.close();
}

(async () => {
  if (!fs.existsSync(OUT)) fs.mkdirSync(OUT, { recursive: true });
  if (!fs.existsSync(CHROME)) { console.error('chrome not found: ' + CHROME); process.exit(1); }
  process.env.LD_LIBRARY_PATH = '/workspace/.apt/root/usr/lib/x86_64-linux-gnu:/workspace/libdl/root/usr/lib/x86_64-linux-gnu';
  const { srv, port } = await serve(ROOT);
  const base = 'http://127.0.0.1:' + port + '/';
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'] });
  try {
    await run(browser, base);
  } catch (e) {
    results.errors.push('fatal: ' + String((e && e.stack) || e));
    console.error('E2E fatal:', e);
  } finally {
    try { await browser.close(); } catch (e) {}
    try { srv.close(); } catch (e) {}
  }
  const pass = results.checks.filter(c => c.ok).length, fail = results.checks.length - pass;
  results.pass = pass; results.fail = fail;
  fs.writeFileSync(REPORT, JSON.stringify(results, null, 2));
  console.log('\n=== E2E 결과: ' + pass + ' 통과, ' + fail + ' 실패 ===');
  if (results.errors.length) console.log('오류:', results.errors.slice(0, 5));
  process.exit(fail || results.errors.length ? 1 : 0);
})();
