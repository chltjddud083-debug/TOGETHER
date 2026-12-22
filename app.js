/* 동행부 앱 — shell(탭 전환·상단·하단 내비) + 홈 요약 */
(function () {
  'use strict';
  var C = TG;
  var G = {};
  C.app = G;
  C.home = {};

  G.boot = function () {
    try {
      if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
        navigator.serviceWorker.register('sw.js').catch(function () {});
      }
    } catch (e) {}
    C.auth.boot();
    if (C.install && C.install.applyVisibility) C.install.applyVisibility();
  };

  G.start = function () {
    if (C.install && C.install.applyVisibility) C.install.applyVisibility();
    var gate = document.getElementById('authGate'); if (gate) gate.style.display = 'none';
    var shell = document.getElementById('appShell'); if (shell) shell.style.display = 'block';
    if (!C.ui.tab) C.ui.tab = 'home';
    G.render();
    G.animateView();
    if (C.missions && C.missions.resumeTimer) { try { C.missions.resumeTimer(); } catch (e) {} }
  };

  /* 탭 전환 시 콘텐츠 페이드+미세 슬라이드 인 (transform/opacity GPU 가속) */
  G.animateView = function () {
    var root = C.$('app'); if (!root || !root.classList) return;
    root.classList.remove('view-enter');
    try { void root.offsetWidth; } catch (e) {}
    root.classList.add('view-enter');
  };

  G.go = function (tab) {
    var changed = C.ui.tab !== tab;
    C.ui.tab = tab;
    C.closeModal();
    if (C.missions && C.missions.closeMission) { try { C.missions.closeMission(true); } catch (e) {} }
    G.render();
    if (changed) G.animateView();
    try { window.scrollTo(0, 0); } catch (e) {}
  };

  G.render = function () {
    var me = C.auth.me();
    if (!me) { C.auth.renderGate('login'); return; }
    var who = C.$('whoami');
    if (who) who.innerHTML = '<b>' + C.esc(me.name || me.id) + '</b> ' + C.roleBadge(me.role || 'member');
    var navBtns = document.querySelectorAll('.bnav-btn');
    for (var i = 0; i < navBtns.length; i++) {
      navBtns[i].classList.toggle('active', navBtns[i].getAttribute('data-tab') === C.ui.tab);
    }
    var root = C.$('app');
    if (!root) return;
    var tab = C.ui.tab;
    if (tab === 'home') C.home.render(root);
    else if (tab === 'fellowship') C.fellowship.render(root);
    else if (tab === 'mission') C.missions.render(root);
    else if (tab === 'meeting') C.attendance.render(root);
    else if (tab === 'accounting') C.accounting.render(root);
    else if (tab === 'admin') C.admin.render(root);
    else C.home.render(root);
    C._renderedVersion = C.dataVersion;
  };

  /* 서버 동기화 후 조용한 재렌더 — 입력 중이거나 모달이 열려 있으면 건드리지 않음 */
  G.refresh = function () {
    var me = C.auth.me(); if (!me) return;
    if (document.body && document.body.classList && document.body.classList.contains('modal-open')) return;
    var ae = document.activeElement;
    if (ae && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName || '') && ae.type !== 'checkbox' && ae.type !== 'radio') return;
    G.render();
  };

  /* ======================= 홈 / 요약 ======================= */
  C.home.render = function (root) {
    var me = C.auth.me();
    if (!me) return;
    var today = C.today();
    var M = C.missions;
    var refs = M.todayRefs(today);
    var mc = M.mcheyneState(me.key, today); // [bool,bool,bool,bool]
    var mcCount = mc.filter(Boolean).length;
    var done = M.isDone(me.key, today);
    var cy = M.cycleStatus(me.key);
    var doneCount = cy.done;
    var cfg = M.cfg();

    var rep = M.report(M.periodRange('lastweek'));
    var thisRep = M.report(M.periodRange('thisweek'));
    var mine = null, mineThis = null;
    rep.users.forEach(function (u) { if (u.key === me.key) mine = u; });
    thisRep.users.forEach(function (u) { if (u.key === me.key) mineThis = u; });
    var myFineLast = mine ? mine.totalFine : 0;
    var myFineThis = mineThis ? mineThis.totalFine : 0;

    // 오늘의 맥체인 카드
    var mcHtml = '';
    if (refs) {
      mcHtml = '<div class="card home-mc">' +
        '<div class="card-head"><div><div class="card-title">📚 오늘의 맥체인 성경</div><div class="card-sub">' + C.fmtDay(today) + ' · 4본문 중 <b>' + mcCount + '/4</b></div></div>' +
        (mcCount === 4 ? '<span class="pill ok">모두 읽음 ✓</span>' : '') + '</div>' +
        '<div class="mc-quick">' +
        refs.map(function (r, i) {
          return '<button type="button" class="mc-chip' + (mc[i] ? ' done' : '') + '" id="homeMc' + i + '" onclick="TG.home.toggleMc(' + i + ')" title="' + C.esc(r) + '">' +
            '<span class="mc-chk">' + (mc[i] ? '✓' : (i + 1)) + '</span><span class="mc-abbr">' + C.esc(C.abbrRef(r)) + '</span><span class="mc-full">' + C.esc(r) + '</span></button>';
        }).join('') +
        '</div>' +
        '<div class="mc-bar"><div class="bar"><div class="bar-fill" style="width:' + (mcCount * 25) + '%"></div></div></div>' +
        '<button class="btn ghost small" onclick="TG.home.goMission(\'mcheyne\')">전체 읽기표 보기 →</button>' +
        '</div>';
    } else {
      mcHtml = '<div class="card home-mc"><div class="card-title">📚 오늘의 맥체인 성경</div><div class="empty">오늘(' + C.fmtDay(today) + ')은 맥체인 365일 읽기표에 없는 날입니다. 3월 1일 본문을 읽거나 전날 본문을 복습해 보세요.</div></div>';
    }

    // 내 미션 진행률: 오늘 미션(매일) / 이번 주 미션(주 1회, 월~일) 분리 (각 항목 클릭 → 미션 탭 해당 카드로 이동)
    var mdefs = M.DEFS;
    var dailyDefs = mdefs.filter(function (d) { return cfg[d.k].freq !== 'weekly'; });
    var weeklyDefs = mdefs.filter(function (d) { return cfg[d.k].freq === 'weekly'; });
    var mRow = function (d) {
      var ok = cy.status[d.k] === 'done';
      var weekly = cfg[d.k].freq === 'weekly';
      var pillTxt = weekly ? (ok ? '이번 주 완료 ✓' : '이번 주 진행 중') : (ok ? '오늘 완료 ✓' : '오늘 미완료');
      return '<button type="button" class="mprog-row' + (ok ? ' ok' : '') + '" id="homeMission_' + d.k + '" onclick="TG.home.goMission(\'' + d.k + '\')">' +
        '<span class="mprog-ico">' + d.icon + '</span>' +
        '<span class="mprog-name">' + d.name + ' <span class="muted small">' + (weekly ? '주 1회(월~일)' : '매일') + '</span></span>' +
        '<span class="pill ' + (ok ? 'ok' : 'todo') + '">' + pillTxt + '</span>' +
        '<span class="chev">›</span></button>';
    };
    var homeGroup = function (id, title, defs, doneN, totalN, note) {
      if (!defs.length) {
        return '<div class="prog-group empty" id="' + id + '"><div class="prog-group-head"><b>' + title + '</b><span class="muted small">없음</span></div>' +
          '<div class="foot-note">설정된 ' + title + '이 없습니다.</div></div>';
      }
      var pct = totalN ? Math.round(doneN / totalN * 100) : 0;
      return '<div class="prog-group" id="' + id + '">' +
        '<div class="prog-group-head"><b>' + title + '</b>' + (note ? '<span class="muted small">' + note + '</span>' : '') +
        '<span class="prog-count">' + doneN + '/' + totalN + '</span></div>' +
        '<div class="bar" style="margin-bottom:2px"><div class="bar-fill" style="width:' + pct + '%"></div></div>' +
        defs.map(mRow).join('') + '</div>';
    };

    var fineHtml = '';
    if (mine || mineThis || M.isParticipant(me.key)) {
      fineHtml = '<div class="fine-mini">' +
        '<div class="fine-mini-item"><div class="fine-mini-l">지난주 내 벌금</div><div class="fine-mini-v" id="homeMyFine">' + C.won(myFineLast) + '</div></div>' +
        '<div class="fine-mini-item"><div class="fine-mini-l">지난주 전체 벌금</div><div class="fine-mini-v accent" id="homeAllFine">' + C.won(rep.totalFine) + '</div></div>' +
        '</div>' +
        '<div class="fine-now" id="homeThisWeek"><span class="pill doing">이번 주(진행 중)</span> 내 <b id="homeWeekMine">' + C.won(myFineThis) + '</b> · 전체 <b id="homeWeekAll">' + C.won(thisRep.totalFine) + '</b></div>';
    } else {
      fineHtml = '<div class="fine-mini">' +
        '<div class="fine-mini-item"><div class="fine-mini-l">지난주 전체 벌금</div><div class="fine-mini-v accent" id="homeAllFine">' + C.won(rep.totalFine) + '</div></div>' +
        '<div class="fine-mini-item"><div class="fine-mini-l">이번 주(진행 중) 전체</div><div class="fine-mini-v" id="homeWeekAll">' + C.won(thisRep.totalFine) + '</div></div>' +
        '</div>' +
        '<div class="fine-now"><span class="pill doing">내 계정</span> ' + C.esc(C.roleName(me.role)) + ' · 미션 미참여</div>';
    }

    // 최근 교제록 3건
    var allF = [];
    for (var k in C.data.together_fellowship) {
      var e = C.data.together_fellowship[k]; if (!e) continue;
      allF.push(Object.assign({ id: k }, e));
    }
    allF.sort(function (a, b) { return (b.date || '').localeCompare(a.date || '') || (b.createdAt || 0) - (a.createdAt || 0); });
    var recent = allF.slice(0, 3);
    var typeLabel = { officer: '임원교제', visit: '심방', dept: '부서교제' };
    var recentHtml = recent.length ? recent.map(function (e) {
      var go = 'TG.app.go(\'fellowship\');TG.fellowship.setType(\'' + C.esc(e.type || 'officer') + '\')';
      return '<button type="button" class="recent-row" onclick="' + go + '">' +
        '<span class="tag t-' + C.esc(e.type || 'officer') + '">' + (typeLabel[e.type] || '교제') + '</span>' +
        '<span class="recent-main"><b>' + C.esc(e.title || '(제목 없음)') + '</b>' +
        '<span class="muted small">' + C.fmtShort(e.date) + ' · ' + C.esc(e.author || '') + (e.place ? ' · ' + C.esc(e.place) : '') + '</span></span>' +
        '<span class="chev">›</span></button>';
    }).join('') : '<div class="empty">아직 교제록이 없습니다. 첫 기록을 남겨 보세요.</div>';

    root.innerHTML =
      '<section class="home-hero">' +
      '<div class="hero-motto">주와 함께 가는 길, 함께 지어져 가는 동행부</div>' +
      '<div class="hero-verse">에베소서 2:22</div>' +
      '<div class="hero-greet">' + C.esc(me.name || me.id) + ' 님, 오늘도 함께 걸어요 🤝</div>' +
      '<div class="hero-date">' + C.fmtDay(today) + '</div>' +
      '</section>' +
      mcHtml +
      '<div class="card">' +
      '<div class="card-head"><div class="card-title">🎯 내 미션 진행률</div><span class="pill ' + (doneCount === cy.total ? 'ok' : '') + '">달성 ' + doneCount + '/' + cy.total + '</span></div>' +
      homeGroup('homeTodayGroup', '오늘 미션', dailyDefs, cy.dailyDone, cy.dailyTotal, '매일') +
      homeGroup('homeWeekGroup', '이번 주 미션', weeklyDefs, cy.weeklyDone, cy.weeklyTotal, C.fmtShort(C.weekStart(today)) + ' ~ ' + C.fmtShort(C.weekEnd(today))) +
      '</div>' +
      '<div class="card">' +
      '<div class="card-head"><div class="card-title">💰 주간 벌금 요약 (월~일)</div><button class="btn ghost small" onclick="TG.app.go(\'mission\');TG.missions.setView(\'all\')">전체 현황 →</button></div>' +
      fineHtml +
      '<div class="foot-note">주간 정산(월~일) 기준 · 지나간 날만 벌금 계산 · 오늘/이번 주 주간 미션은 진행 중 · 시작 기준일 이전은 미부과</div>' +
      '</div>' +
      '<div class="card">' +
      '<div class="card-head"><div class="card-title">📝 최근 교제록</div><span class="muted small">최근 3건</span></div>' +
      recentHtml +
      '</div>';
  };

  C.home.toggleMc = async function (i) {
    var me = C.auth.me(); if (!me) return;
    try {
      await C.missions.toggleMcheyne(C.today(), i);
      G.render();
    } catch (e) {}
  };
  /* 홈의 내 미션 항목 클릭 → 미션(내 미션) 탭으로 이동하면서 해당 미션 팝업 시트를 바로 연다 */
  C.home.goMission = function (k) {
    C.ui.mView = 'mine';
    G.go('mission');
    if (C.missions && C.missions.openMission) {
      if (k === 'mcheyne' && C.missions) C.missions.mcDate = C.today();
      C.missions.openMission(k);
    }
  };
})();
