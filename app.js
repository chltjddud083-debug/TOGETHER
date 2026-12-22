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
  };

  G.start = function () {
    var gate = document.getElementById('authGate'); if (gate) gate.style.display = 'none';
    var shell = document.getElementById('appShell'); if (shell) shell.style.display = 'block';
    if (!C.ui.tab) C.ui.tab = 'home';
    G.render();
    if (C.missions && C.missions.resumeTimer) { try { C.missions.resumeTimer(); } catch (e) {} }
  };

  G.go = function (tab) {
    C.ui.tab = tab;
    C.closeModal();
    G.render();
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
    else if (tab === 'admin') C.admin.render(root);
    else C.home.render(root);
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

    var rep = M.report(M.periodRange('month'));
    var mine = null;
    rep.users.forEach(function (u) { if (u.key === me.key) mine = u; });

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
        '<button class="btn ghost small" onclick="TG.app.go(\'mission\');TG.missions.setMcDate(\'' + today + '\')">전체 읽기표 보기 →</button>' +
        '</div>';
    } else {
      mcHtml = '<div class="card home-mc"><div class="card-title">📚 오늘의 맥체인 성경</div><div class="empty">오늘(' + C.fmtDay(today) + ')은 맥체인 365일 읽기표에 없는 날입니다. 3월 1일 본문을 읽거나 전날 본문을 복습해 보세요.</div></div>';
    }

    // 내 미션 진행률 (각 항목 클릭 → 미션 탭 해당 카드로 이동)
    var mdefs = M.DEFS;
    var rows = mdefs.map(function (d) {
      var ok = cy.status[d.k] === 'done';
      var mcfg = cfg[d.k] || {};
      var weekly = mcfg.freq === 'weekly';
      var pillTxt = weekly ? (ok ? '이번 주 완료 ✓' : '이번 주 진행 중') : (ok ? '오늘 완료 ✓' : '오늘 미완료');
      return '<button type="button" class="mprog-row' + (ok ? ' ok' : '') + '" id="homeMission_' + d.k + '" onclick="TG.home.goMission(\'' + d.k + '\')">' +
        '<span class="mprog-ico">' + d.icon + '</span>' +
        '<span class="mprog-name">' + d.name + ' <span class="muted small">' + (weekly ? '주 1회(월~일)' : '매일') + '</span></span>' +
        '<span class="pill ' + (ok ? 'ok' : 'todo') + '">' + pillTxt + '</span>' +
        '<span class="chev">›</span></button>';
    }).join('');

    var fineHtml = '';
    if (mine) {
      fineHtml = '<div class="fine-mini">' +
        '<div class="fine-mini-item"><div class="fine-mini-l">이번 달 내 벌금</div><div class="fine-mini-v" id="homeMyFine">' + C.won(mine.totalFine) + '</div></div>' +
        '<div class="fine-mini-item"><div class="fine-mini-l">이번 달 전체 벌금</div><div class="fine-mini-v accent" id="homeAllFine">' + C.won(rep.totalFine) + '</div></div>' +
        '</div>';
    } else {
      fineHtml = '<div class="fine-mini">' +
        '<div class="fine-mini-item"><div class="fine-mini-l">이번 달 임원 전체 벌금</div><div class="fine-mini-v accent" id="homeAllFine">' + C.won(rep.totalFine) + '</div></div>' +
        '<div class="fine-mini-item"><div class="fine-mini-l">내 계정</div><div class="fine-mini-v">' + C.esc(C.roleName(me.role)) + ' · 미션 미참여</div></div>' +
        '</div>';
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
      var go = e.type === 'dept'
        ? 'TG.app.go(\'meeting\');TG.attendance.setView(\'dept\')'
        : 'TG.app.go(\'fellowship\');TG.fellowship.setType(\'' + C.esc(e.type || 'officer') + '\')';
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
      '<div class="card install-card" id="homeInstall">' +
      '<div class="card-head"><div><div class="card-title">📲 앱으로 설치</div><div class="card-sub">홈 화면에 추가하면 앱처럼 바로 열려요</div></div>' +
      C.install.btnHtml('small primary', 'installBtnHome') + '</div></div>' +
      mcHtml +
      '<div class="card">' +
      '<div class="card-head"><div class="card-title">🎯 내 미션 진행률</div><span class="pill ' + (doneCount === 4 ? 'ok' : '') + '">오늘 ' + doneCount + '/4</span></div>' +
      '<div class="bar" style="margin-bottom:10px"><div class="bar-fill" style="width:' + (doneCount * 25) + '%"></div></div>' +
      rows +
      '<div class="btn-row" style="margin-top:10px">' +
      '<button class="btn primary small" onclick="TG.app.go(\'mission\');TG.missions.openPrayer()">⏱ 기도 10분 타이머</button>' +
      '<button class="btn ghost small" onclick="TG.app.go(\'mission\');TG.missions.setView(\'mine\')">미션 하러 가기 →</button>' +
      '</div>' +
      '</div>' +
      '<div class="card">' +
      '<div class="card-head"><div class="card-title">💰 이번 달 벌금 요약</div><button class="btn ghost small" onclick="TG.app.go(\'mission\');TG.missions.setView(\'all\')">전체 현황 →</button></div>' +
      fineHtml +
      '<div class="foot-note">기준: 지나간 날만 벌금 계산 · 오늘/이번 주는 진행 중 · 시작 기준일 이전은 미부과</div>' +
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
  /* 홈의 내 미션 항목 클릭 → 미션(내 미션) 탭의 해당 미션 카드로 바로 이동·포커스 */
  C.home.goMission = function (k) {
    var ids = { mcheyne: 'mcheyneCard', prayer: 'prayerCard', piece: 'pieceCard', thanks: 'thanksCard' };
    C.ui.tab = 'mission'; C.ui.mView = 'mine';
    if (k === 'mcheyne' && C.missions) C.missions.mcDate = C.today();
    G.render();
    try { window.scrollTo(0, 0); } catch (e) {}
    var el = C.$(ids[k] || 'missionProgress');
    if (el) setTimeout(function () { try { el.scrollIntoView({ block: 'start', behavior: 'smooth' }); } catch (e) {} }, 60);
  };
})();
