/* 동행부 앱 — 교제록: 부서 교제록 · 임원 교제록 · 심방 교제록 (together_fellowship) */
(function () {
  'use strict';
  var C = TG;
  var F = {};
  C.fellowship = F;

  F.TYPES = {
    events: { label: '일정', icon: '📅', tag: '일정', sub: '교회·청년회·동행부 일정' },
    dept: { label: '부서 교제록', icon: '⛪', tag: '부서교제', sub: '부서 모임·행사에서 나눈 교제 기록' },
    officer: { label: '임원 교제록', icon: '👥', tag: '임원교제', sub: '임원 모임에서 나눈 교제와 기도제목' },
    visit: { label: '심방 교제록', icon: '💌', tag: '심방', sub: '부서원을 찾아가 나눈 심방 기록' }
  };
  F.ORDER = ['events', 'dept', 'officer', 'visit'];
  F.state = {
    events: { q: '', from: '', to: '' },
    officer: { q: '', from: '', to: '' },
    visit: { q: '', from: '', to: '' },
    dept: { q: '', from: '', to: '' }
  };
  F.form = null;
  /* 펼침 상태(기본 접힘) — 카드 id별로 기억하고 목록 재렌더에도 유지 */
  F.open = {};

  F.isType = function (t) { return t === 'events' || t === 'dept' || t === 'officer' || t === 'visit'; };
  F.setType = function (t) {
    C.ui.fellowshipType = F.isType(t) ? t : 'events';
    C.saveRoute();
    F.render(C.$('app'));
  };
  F.setView = F.setType;

  F.entries = function (type) {
    var out = [];
    for (var k in C.data.together_fellowship) {
      var e = C.data.together_fellowship[k]; if (!e || e.type !== type) continue;
      out.push(Object.assign({ id: k }, e));
    }
    out.sort(function (a, b) { return (b.date || '').localeCompare(a.date || '') || (b.createdAt || 0) - (a.createdAt || 0); });
    return out;
  };
  F.filtered = function (type) {
    var st = F.state[type] || {};
    var q = String(st.q || '').trim().toLowerCase();
    return F.entries(type).filter(function (e) {
      if (st.from && (e.date || '') < st.from) return false;
      if (st.to && (e.date || '') > st.to) return false;
      if (q) {
        var hay = [e.title, e.place, e.body, e.author, (e.people || []).join(' '), e.date].join(' ').toLowerCase();
        if (hay.indexOf(q) < 0) return false;
      }
      return true;
    });
  };

  F.render = function (root) {
    if (!root) return;
    var cur = C.ui.fellowshipType;
    var type = F.isType(cur) ? cur : 'events';
    var seg = '<div class="seg f-seg f-seg4">' + F.ORDER.map(function (t) {
      var info = F.TYPES[t];
      return '<button class="seg-btn' + (type === t ? ' active' : '') + '" data-ft="' + t + '" onclick="TG.fellowship.setType(\'' + t + '\')">' + info.icon + ' ' + info.label + '</button>';
    }).join('') + '</div>';
    var body = type === 'events' ? ((C.events && C.events.viewHtml) ? C.events.viewHtml() : '<div class="empty">일정 모듈을 불러오지 못했습니다.</div>') : F.sectionHtml(type);
    root.innerHTML = '<div class="page">' + seg + body + '</div>';
  };

  F.sectionHtml = function (type) {
    var t = F.TYPES[type] || F.TYPES.officer;
    var st = F.state[type] || (F.state[type] = { q: '', from: '', to: '' });
    var can = C.auth.isOfficer();
    var list = F.filtered(type);
    var dateFilter = type !== 'dept';
    return '<div class="card f-section" data-ftype="' + type + '">' +
      '<div class="card-head"><div><div class="card-title">' + t.icon + ' ' + t.label + '</div><div class="card-sub">' + t.sub + ' · ' + list.length + '건</div></div>' +
      (can ? '<button type="button" class="btn primary small" id="fNew_' + type + '" onclick="TG.fellowship.openForm(\'' + type + '\')">➕ 새 기록</button>' : '<span class="muted small">🔒 열람 전용</span>') +
      '</div>' +
      '<div class="f-tools">' +
      '<input class="input f-search" id="fQ_' + type + '" type="search" placeholder="🔍 제목·참여자·장소·내용 검색" value="' + C.esc(st.q) + '" oninput="TG.fellowship.setQuery(\'' + type + '\',this.value)">' +
      (dateFilter ?
        '<div class="f-dates"><input class="input date-input" type="date" id="fFrom_' + type + '" value="' + C.esc(st.from) + '" onchange="TG.fellowship.setDateFilter(\'' + type + '\',\'from\',this.value)" title="시작일"><span class="muted">~</span><input class="input date-input" type="date" id="fTo_' + type + '" value="' + C.esc(st.to) + '" onchange="TG.fellowship.setDateFilter(\'' + type + '\',\'to\',this.value)" title="종료일">' +
        ((st.from || st.to) ? '<button type="button" class="mini-btn" onclick="TG.fellowship.clearFilter(\'' + type + '\')">초기화</button>' : '') + '</div>' : '') +
      '</div>' +
      '<div class="f-list" id="fList_' + type + '">' + F.listHtml(type) + '</div>' +
      '</div>';
  };

  F.listHtml = function (type) {
    var t = F.TYPES[type] || F.TYPES.officer;
    var list = F.filtered(type);
    if (!list.length) {
      var st = F.state[type] || {};
      return '<div class="empty">' + ((st.q || st.from || st.to) ? '검색·날짜 조건에 맞는 기록이 없습니다.' : '아직 기록이 없습니다. 첫 교제를 남겨 보세요.') + '</div>';
    }
    var me = C.auth.me();
    return list.map(function (e) {
      var canEdit = C.auth.isOfficer() || (me && e.authorKey === me.key);
      var people = (e.people || []).filter(Boolean);
      var open = !!F.open[e.id];
      return '<div class="card fcard ' + (open ? 'open' : 'collapsed') + '" data-id="' + C.esc(e.id) + '">' +
        '<button type="button" class="fcard-sum" aria-expanded="' + (open ? 'true' : 'false') + '" onclick="TG.fellowship.toggleCard(this)">' +
        '<span class="fcard-sum-main"><span class="fcard-title">' + C.esc(e.title || '(제목 없음)') + '</span>' +
        '<span class="fcard-sumline"><span class="tag t-' + type + '">' + t.tag + '</span><span class="fcard-date">' + C.fmtDay(e.date) + '</span>' + (e.author ? '<span class="fcard-author">· ' + C.esc(e.author) + '</span>' : '') + '</span></span>' +
        '<span class="fcard-chev" aria-hidden="true">' + (open ? '▴' : '▾') + '</span>' +
        '</button>' +
        '<div class="fcard-detail"' + (open ? '' : ' hidden') + '>' +
        '<div class="fcard-meta">' + (people.length ? '👤 ' + people.map(function (p) { return '<span class="person-chip">' + C.esc(memberDisplay(p)) + '</span>'; }).join(' ') : '') + (e.place ? ' <span class="muted">📍 ' + C.esc(e.place) + '</span>' : '') + '</div>' +
        (e.body ? '<div class="fcard-body">' + C.esc(e.body) + '</div>' : '') +
        '<div class="fcard-foot-row"><span class="fcard-foot">' + C.esc(e.author || '') + (e.updatedAt ? ' · 수정 ' + C.tsFmt(e.updatedAt) : (e.createdAt ? ' · ' + C.tsFmt(e.createdAt) : '')) + '</span>' +
        (canEdit ? '<span class="entry-acts"><button type="button" class="mini-btn" onclick="TG.fellowship.openForm(\'' + type + '\',\'' + C.esc(e.id) + '\')">✏️ 수정</button><button type="button" class="mini-btn danger" onclick="TG.fellowship.confirmDelete(\'' + type + '\',\'' + C.esc(e.id) + '\')">🗑</button></span>' : '') +
        '</div></div>' +
        '</div>';
    }).join('');
  };

  /* 카드 탭 → 펼침/접힘 (기본 접힘: 제목·날짜·작성자 한 줄만 보이고 본문·참석자·수정/삭제는 숨김) */
  F.toggleCard = function (el) {
    var card = el && el.closest ? el.closest('.fcard') : null; if (!card) return;
    var id = card.getAttribute('data-id');
    var detail = card.querySelector('.fcard-detail');
    var isOpen = !card.classList.contains('open');
    if (isOpen) F.open[id] = true; else delete F.open[id];
    if (detail) {
      detail.hidden = !isOpen;
      if (isOpen) { detail.classList.remove('fcard-anim'); void detail.offsetWidth; detail.classList.add('fcard-anim'); }
    }
    card.classList.toggle('open', isOpen);
    card.classList.toggle('collapsed', !isOpen);
    el.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
    var ch = el.querySelector('.fcard-chev'); if (ch) ch.textContent = isOpen ? '▴' : '▾';
  };
  F.toggleCardById = function (id) {
    var box = document.querySelector ? document.querySelector('.fcard[data-id="' + String(id).replace(/"/g, '\\"') + '"]') : null;
    if (box) F.toggleCard(box.querySelector('.fcard-sum'));
  };
  F.isCardOpen = function (id) { return !!F.open[id]; };

  F.refreshList = function (type) {
    var box = C.$('fList_' + type);
    if (box) box.innerHTML = F.listHtml(type);
    // 헤더 건수 갱신
    var sec = box ? box.closest('.f-section') : null;
    if (sec) { var sub = sec.querySelector('.card-sub'); if (sub) { var t = F.TYPES[type]; sub.textContent = t.sub + ' · ' + F.filtered(type).length + '건'; } }
  };
  F.setQuery = function (type, v) { F.state[type].q = v; F.refreshList(type); };
  F.setDateFilter = function (type, which, v) { F.state[type][which] = v; F.renderCurrent(); };
  F.clearFilter = function (type) { F.state[type].from = ''; F.state[type].to = ''; F.state[type].q = ''; F.renderCurrent(); };

  F.renderCurrent = function () {
    if (C.ui.tab === 'meeting') { if (C.attendance && C.attendance.render) C.attendance.render(C.$('app')); }
    else if (C.ui.tab === 'fellowship') F.render(C.$('app'));
    else C.app.render();
  };

  /* 부서원 이름 → 표시 이름(형제 b / 자매 s). 등록 부서원이 아니면 입력 그대로(자유 텍스트 호환) */
  function memberDisplay(name) {
    var AX = C.attendance, mem = C.data.together_members || {};
    for (var k in mem) {
      var m = mem[k]; if (!m) continue;
      var dn = (AX && AX.displayName) ? AX.displayName(m) : (m.name || '');
      if (m.name === name || dn === name) return dn;
    }
    return name;
  }

  F.peoplePool = function () {
    var mem = C.data.together_members || {}, list = [], seen = {};
    for (var k in mem) { var m = mem[k]; if (!m || m.active === false || m.longAbsent === true || !m.name) continue; list.push(Object.assign({ id: k }, m)); }
    list = (C.attendance && C.attendance.sortByOrder) ? C.attendance.sortByOrder(list) : list;
    var names = [];
    list.forEach(function (m) {
      var dn = (C.attendance && C.attendance.displayName) ? C.attendance.displayName(m) : m.name;
      if (!seen[dn]) { seen[dn] = 1; names.push(dn); }
    });
    return names;
  };
  /* 임원 교제록: 승인된 임원(오너·관리자·임원) 계정 이름 / 부서·심방: 출석부 부서원 현황 연동 */
  F.officerPool = function () {
    var users = C.data.together_users || {}, list = [], seen = {};
    for (var k in users) {
      var u = users[k]; if (!u || u.deletedAt || u.status === 'pending' || u.status === 'rejected') continue;
      if (u.role !== 'owner' && u.role !== 'admin' && u.role !== 'officer') continue;
      var nm = u.name || u.id || ''; if (!nm || seen[nm]) continue;
      seen[nm] = 1;
      list.push({ name: nm, role: u.role });
    }
    var ord = { owner: 0, admin: 1, officer: 2 };
    list.sort(function (a, b) { return (ord[a.role] - ord[b.role]) || a.name.localeCompare(b.name, 'ko'); });
    return list.map(function (x) { return x.name; });
  };
  F.peoplePoolFor = function (type) {
    if (type === 'officer') return F.officerPool();
    return F.peoplePool();
  };

  F.openForm = function (type, id) {
    if (!C.auth.isOfficer()) { C.toast('교제록 작성·수정은 임원 이상만 할 수 있습니다.', 'info'); return; }
    var e = id ? (C.data.together_fellowship || {})[id] : null;
    var t = F.TYPES[type] || F.TYPES.officer;
    F.form = { type: type, id: id || null, people: e && Array.isArray(e.people) ? e.people.map(memberDisplay) : [] };
    var pool = F.peoplePoolFor(type);
    var extra = F.form.people.filter(function (p) { return pool.indexOf(p) < 0; });
    F._pool = pool.concat(extra);
    F._extra = extra.slice();
    var html = '' +
      '<div class="form-grid">' +
      '<label class="cfg-lab">날짜<input class="input" id="fDate" type="date" value="' + C.esc(e && C.isYmd(e.date) ? e.date : C.today()) + '"></label>' +
      '<label class="cfg-lab">장소<input class="input" id="fPlace" type="text" placeholder="예: 교회 2층 청년부실" value="' + C.esc(e ? (e.place || '') : '') + '"></label>' +
      '</div>' +
      '<label class="flabel" for="fTitle">' + (type === 'visit' ? '제목 (심방 대상·목적)' : (type === 'dept' ? '제목 (모임명)' : '제목 (모임명)')) + '</label>' +
      '<input class="input" id="fTitle" type="text" placeholder="' + (type === 'visit' ? '예: 김OO 성도 가정 심방' : '예: 12월 임원 교제의 밤') + '" value="' + C.esc(e ? (e.title || '') : '') + '">' +
      '<div class="flabel">' + (type === 'visit' ? '심방 대상자' : (type === 'officer' ? '참석 임원' : '참석자')) + ' <span class="muted small">' + (type === 'officer' ? '임원 계정을 누르면 참석 선택' : '부서원을 누르면 참석 선택 · 직접 입력도 가능') + '</span></div>' +
      '<div id="fPeopleBox" class="people-box">' + F.peopleBoxHtml() + '</div>' +
      '<div class="field-with-btn"><input class="input" id="fPeopleAdd" type="text" placeholder="이름 직접 입력" onkeydown="if(event.key===\'Enter\'){event.preventDefault();TG.fellowship.addPerson()}">' +
      '<button type="button" class="btn ghost" onclick="TG.fellowship.addPerson()">추가</button></div>' +
      '<label class="flabel" for="fBody">본문 (교제 내용·기도제목)</label>' +
      '<textarea class="input textarea" id="fBody" rows="5" placeholder="나눈 이야기, 기도제목, 은혜를 적어 주세요">' + C.esc(e ? (e.body || '') : '') + '</textarea>' +
      '<div class="modal-actions"><button type="button" class="btn ghost" onclick="TG.closeModal()">취소</button><button type="button" class="btn primary" id="fSaveBtn" onclick="TG.fellowship.saveForm()">' + (id ? '수정 저장' : '저장') + '</button></div>';
    C.modal((id ? '✏️ ' : '➕ ') + t.label, html, { wide: true });
  };

  F.peopleBoxHtml = function () {
    var pool = (F._pool || []).slice();
    var sel = (F.form && F.form.people) || [];
    var names = pool.slice();
    sel.forEach(function (p) { if (names.indexOf(p) < 0) names.push(p); });
    var tools = '<div class="people-tools">' +
      '<button type="button" class="mini-btn" id="fPeopleAll" onclick="TG.fellowship.setAllPeople(true)">✓ 전체 선택</button>' +
      '<button type="button" class="mini-btn" id="fPeopleNone" onclick="TG.fellowship.setAllPeople(false)">전체 해제</button>' +
      '<span class="muted small people-count">' + sel.length + '명 선택</span></div>';
    if (!names.length) return tools + '<div class="muted small">등록된 후보가 없습니다. 아래에서 이름을 직접 입력하세요.</div>';
    var chips = '<div class="people-chips">' + names.map(function (n) {
      var on = sel.indexOf(n) >= 0;
      return '<button type="button" class="person-toggle' + (on ? ' on' : '') + '" data-p="' + C.esc(n) + '" aria-pressed="' + (on ? 'true' : 'false') + '" onclick="TG.fellowship.togglePerson(this.getAttribute(\'data-p\'))">' + (on ? '✓ ' : '') + C.esc(n) + '</button>';
    }).join('') + '</div>';
    return tools + chips;
  };
  F.renderPeopleBox = function () { var box = C.$('fPeopleBox'); if (box) box.innerHTML = F.peopleBoxHtml(); };
  F.togglePerson = function (name) {
    if (!F.form) return;
    var i = F.form.people.indexOf(name);
    if (i >= 0) F.form.people.splice(i, 1); else F.form.people.push(name);
    F.renderPeopleBox();
  };
  F.setAllPeople = function (on) {
    if (!F.form) return;
    if (on) {
      var all = (F._pool || []).slice();
      (F._extra || []).forEach(function (p) { if (all.indexOf(p) < 0) all.push(p); });
      F.form.people = all;
    } else F.form.people = [];
    F.renderPeopleBox();
  };
  F.addPerson = function () {
    if (!F.form) return;
    var inp = C.$('fPeopleAdd'); if (!inp) return;
    var names = inp.value.split(',').map(function (s) { return s.trim(); }).filter(Boolean);
    if (!names.length) return;
    names.forEach(function (n) { if (F.form.people.indexOf(n) < 0) F.form.people.push(n); });
    inp.value = '';
    var pool = F._pool || [];
    F._pool = pool.concat(names.filter(function (n) { return pool.indexOf(n) < 0; }));
    F._extra = (F._extra || []).concat(names.filter(function (n) { return F._extra.indexOf(n) < 0; }));
    F.renderPeopleBox();
  };

  F.saveForm = async function () {
    try {
      if (!F.form) return;
      var me = C.auth.me(); if (!me) throw new Error('로그인이 필요합니다.');
      var date = C.val('fDate'), title = C.val('fTitle'), place = C.val('fPlace'), body = C.val('fBody');
      if (!C.isYmd(date)) throw new Error('날짜를 선택하세요.');
      if (!title) throw new Error('제목을 입력하세요.');
      var people = (F.form.people || []).slice();
      var type = F.form.type, id = F.form.id;
      var btn = C.$('fSaveBtn'); if (btn) btn.disabled = true;
      if (id) {
        await C.db.patch('together_fellowship/' + id, { date: date, title: title, people: people, place: place, body: body, updatedAt: Date.now(), updatedBy: me.name || me.id });
        C.toast('수정되었습니다.', 'success');
      } else {
        await C.db.post('together_fellowship', { type: type, date: date, title: title, people: people, place: place, body: body, author: me.name || me.id, authorKey: me.key, createdAt: Date.now() });
        C.toast('교제록이 저장되었습니다.', 'success');
      }
      F.form = null;
      C.closeModal();
      F.renderCurrent();
    } catch (e) {
      if (!e.code) C.toast(e.message || '오류', 'error');
      var b = C.$('fSaveBtn'); if (b) b.disabled = false;
    }
  };

  F.confirmDelete = function (type, id) {
    C.confirmBox('이 교제록을 삭제할까요? 삭제하면 되돌릴 수 없습니다.', async function () {
      try { await C.db.del('together_fellowship/' + id); C.toast('삭제되었습니다.'); F.renderCurrent(); } catch (e) {}
    });
  };
})();
