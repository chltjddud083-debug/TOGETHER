/* 동행부 앱 — 교제록 › 일정: 교회·청년회·동행부 일정 관리 (together_events, 종류 설정 _types)
   - 오너·관리자·임원: 일정 추가·수정·삭제·복사·체크리스트·종류 설정 / 부서원: 열람 전용(검색·필터·달력·날짜 팝업)
   - 저장: together_events/<eventId> = { title, typeId, start, end, time, place, note, checklist:[{text,done}], author, authorKey, createdAt, updatedAt }
           together_events/_types = [ { id, name, color, bg }, ... ]  (_types 키는 일정으로 순회하지 않는다) */
(function () {
  'use strict';
  var C = TG;
  var E = {};
  C.events = E;

  E.PATH = 'together_events';
  E.TYPES_KEY = '_types';

  /* 기본 일정 종류 (데이터 없을 때 fallback) */
  E.DEFAULT_TYPES = [
    { id: 'church', name: '교회', color: '#2563eb', bg: '#dbeafe' },
    { id: 'youth', name: '청년회', color: '#16a34a', bg: '#dcfce7' },
    { id: 'together', name: '동행부', color: '#7c3aed', bg: '#ede9fe' }
  ];
  /* 종류 색상 프리셋 (line / bg) */
  E.PRESETS = [
    { key: 'blue', label: '파랑', color: '#2563eb', bg: '#dbeafe' },
    { key: 'green', label: '초록', color: '#16a34a', bg: '#dcfce7' },
    { key: 'purple', label: '보라', color: '#7c3aed', bg: '#ede9fe' },
    { key: 'amber', label: '주황', color: '#d97706', bg: '#fef3c7' },
    { key: 'red', label: '빨강', color: '#dc2626', bg: '#fee2e2' },
    { key: 'teal', label: '청록', color: '#0891b2', bg: '#cffafe' },
    { key: 'pink', label: '분홍', color: '#db2777', bg: '#fce7f3' },
    { key: 'slate', label: '회색', color: '#475569', bg: '#e2e8f0' }
  ];
  E.UNCLASSIFIED = { id: '', name: '미분류', color: '#64748b', bg: '#e2e8f0' };

  E.state = { q: '', typeId: 'all', cal: false, ym: '' };
  E.form = null;
  E.open = {};      /* 펼침 상태(기본 접힘) 카드 id별 기억 */
  E.day = null;     /* { day, focusId } — 날짜 팝업 */
  E._newColor = 'blue';

  function pad(n) { return (n < 10 ? '0' : '') + n; }
  /* onclick="..." 안의 JS 문자열용 이스케이프 */
  E.jsq = function (s) {
    return String(s == null ? '' : s).replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/</g, '&lt;').replace(/"/g, '&quot;');
  };

  /* ---------------- 일정 종류 (_types) ---------------- */
  E.types = function () {
    var raw = (C.data && C.data.together_events) ? C.data.together_events[E.TYPES_KEY] : null;
    if (raw == null) return E.DEFAULT_TYPES.map(function (t) { return Object.assign({}, t); });
    var list = [];
    if (Array.isArray(raw)) list = raw;
    else if (typeof raw === 'object') {
      list = Object.keys(raw).sort().map(function (k) {
        var v = raw[k];
        return (v && typeof v === 'object') ? Object.assign({ id: v.id || k }, v) : null;
      });
    }
    var out = [];
    list.forEach(function (t) {
      if (!t || typeof t !== 'object' || Array.isArray(t)) return;
      var id = String(t.id || '').trim();
      var name = String(t.name || '').trim();
      if (!id || !name) return;
      out.push({ id: id, name: name, color: t.color || '#475569', bg: t.bg || '#e2e8f0' });
    });
    return out;
  };
  E.typeById = function (id) {
    if (id == null || id === '') return null;
    var list = E.types();
    for (var i = 0; i < list.length; i++) if (list[i].id === String(id)) return list[i];
    return null;
  };
  E.typeOf = function (ev) { return E.typeById(ev && ev.typeId) || E.UNCLASSIFIED; };
  E.presetByKey = function (key) {
    for (var i = 0; i < E.PRESETS.length; i++) if (E.PRESETS[i].key === key) return E.PRESETS[i];
    return null;
  };
  E.eventsOfType = function (typeId) {
    var out = [];
    E.all().forEach(function (ev) { if ((E.typeOf(ev).id || '') === String(typeId || '')) out.push(ev); });
    return out;
  };
  E._saveTypes = function (list) {
    var clean = (list || []).map(function (t) { return { id: String(t.id), name: String(t.name), color: t.color, bg: t.bg }; });
    var p = C.db.set(E.PATH + '/' + E.TYPES_KEY, clean);
    if (p && p.catch) p.catch(function () {});
    return p;
  };
  E._newTypeId = function (list) {
    var has = {};
    (list || []).forEach(function (t) { has[t.id] = 1; });
    has.church = has.youth = has.together = 1;
    var id;
    do { id = 'ty' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5); } while (has[id]);
    return id;
  };
  E.addType = function (name) {
    if (!C.auth.isOfficer()) { C.toast('일정 종류 설정은 임원 이상만 할 수 있습니다.', 'info'); return null; }
    var inp = C.$('evTypeNewName');
    var nm = (name != null ? String(name) : (inp ? String(inp.value || '') : '')).trim();
    if (!nm) { C.toast('종류 이름을 입력하세요.', 'info'); return null; }
    var list = E.types();
    if (list.some(function (t) { return t.name === nm; })) { C.toast('같은 이름의 종류가 이미 있습니다.', 'info'); return null; }
    var p = E.presetByKey(E._newColor) || E.PRESETS[0];
    var rec = { id: E._newTypeId(list), name: nm, color: p.color, bg: p.bg };
    list.push(rec);
    E._saveTypes(list);
    /* 다음 추가용 색상은 아직 안 쓰는 프리셋으로 */
    var used = {};
    list.forEach(function (t) { used[t.color] = 1; });
    var next = E.PRESETS.filter(function (x) { return !used[x.color]; })[0] || E.PRESETS[list.length % E.PRESETS.length];
    E._newColor = next.key;
    E.refreshTypesBody();
    E.refreshList();
    C.toast('일정 종류가 추가되었습니다.', 'success');
    return rec;
  };
  E.renameType = function (id, name) {
    if (!C.auth.isOfficer()) { C.toast('일정 종류 설정은 임원 이상만 할 수 있습니다.', 'info'); return false; }
    var list = E.types(), t = null;
    list.forEach(function (x) { if (x.id === id) t = x; });
    if (!t) return false;
    var nm = String(name == null ? '' : name).trim();
    if (!nm) { C.toast('종류 이름을 입력하세요.', 'info'); E.refreshTypesBody(); return false; }
    if (list.some(function (x) { return x.id !== id && x.name === nm; })) { C.toast('같은 이름의 종류가 이미 있습니다.', 'info'); E.refreshTypesBody(); return false; }
    if (nm === t.name) { E.refreshTypesBody(); return true; }
    t.name = nm;
    E._saveTypes(list);
    E.refreshTypesBody();
    E.refreshList();
    return true;
  };
  E.setTypeColor = function (id, key) {
    if (!C.auth.isOfficer()) { C.toast('일정 종류 설정은 임원 이상만 할 수 있습니다.', 'info'); return false; }
    var p = E.presetByKey(key); if (!p) return false;
    var list = E.types(), t = null;
    list.forEach(function (x) { if (x.id === id) t = x; });
    if (!t) return false;
    if (t.color === p.color && t.bg === p.bg) return true;
    t.color = p.color; t.bg = p.bg;
    E._saveTypes(list);
    E.refreshTypesBody();
    E.refreshList();
    return true;
  };
  E.deleteType = function (id) {
    if (!C.auth.isOfficer()) { C.toast('일정 종류 설정은 임원 이상만 할 수 있습니다.', 'info'); return false; }
    var list = E.types();
    if (!list.some(function (x) { return x.id === id; })) return false;
    if (list.length <= 1) { C.toast('종류가 하나는 남아 있어야 합니다.', 'info'); return false; }
    var next = list.filter(function (x) { return x.id !== id; });
    if (E.state.typeId === id) E.state.typeId = 'all';
    E._saveTypes(next);
    E.refreshTypesBody();
    E.refreshList();
    return true;
  };
  E.confirmDeleteType = function (id) {
    if (!C.auth.isOfficer()) { C.toast('일정 종류 설정은 임원 이상만 할 수 있습니다.', 'info'); return; }
    var list = E.types(), t = null;
    list.forEach(function (x) { if (x.id === id) t = x; });
    if (!t) return;
    if (list.length <= 1) { C.toast('종류가 하나는 남아 있어야 합니다.', 'info'); return; }
    var n = E.all().filter(function (ev) { return ev.typeId === id; }).length;
    C.confirmBox('‘' + t.name + '’ 종류를 삭제할까요?' + (n ? ' 이 종류를 쓰는 일정 ' + n + '건은 미분류로 표시됩니다.' : ''), function () {
      E.deleteType(id);
      E.openTypes();
    });
  };
  E.setNewColor = function (key) {
    if (!E.presetByKey(key)) return;
    E._newColor = key;
    var box = C.$('evNewSwatches');
    if (box) box.innerHTML = E.newSwatchesHtml();
  };
  E.newSwatchesHtml = function () {
    return E.PRESETS.map(function (p) {
      var on = p.key === E._newColor;
      return '<button type="button" class="ev-swatch' + (on ? ' on' : '') + '" data-key="' + p.key + '" style="background:' + p.color + '" title="' + p.label + '" aria-label="' + p.label + '" aria-pressed="' + on + '" onclick="TG.events.setNewColor(\'' + p.key + '\')"></button>';
    }).join('');
  };
  E.typesBodyHtml = function () {
    var types = E.types();
    var rows = types.map(function (t) {
      var tid = C.esc(t.id), jsId = E.jsq(t.id);
      return '<div class="ev-type-row" data-tid="' + tid + '">' +
        '<div class="ev-type-top">' +
        '<i class="ev-dot lg" style="background:' + C.esc(t.color) + '"></i>' +
        '<input class="input ev-type-name" id="evTypeName_' + tid + '" type="text" maxlength="12" value="' + C.esc(t.name) + '" aria-label="일정 종류 이름" onchange="TG.events.renameType(\'' + jsId + '\',this.value)">' +
        '<button type="button" class="mini-btn danger ev-type-del" id="evTypeDel_' + tid + '" onclick="TG.events.confirmDeleteType(\'' + jsId + '\')">🗑 삭제</button>' +
        '</div>' +
        '<div class="ev-swatches">' + E.PRESETS.map(function (p) {
          var on = p.color === t.color;
          return '<button type="button" class="ev-swatch' + (on ? ' on' : '') + '" data-key="' + p.key + '" style="background:' + p.color + '" title="' + p.label + '" aria-label="' + p.label + '" aria-pressed="' + on + '" onclick="TG.events.setTypeColor(\'' + jsId + '\',\'' + p.key + '\')"></button>';
        }).join('') + '</div>' +
        '</div>';
    }).join('');
    var add = '<div class="ev-type-add">' +
      '<div class="sub-title">➕ 새 일정 종류 추가</div>' +
      '<div class="ev-type-top">' +
      '<input class="input" id="evTypeNewName" type="text" maxlength="12" placeholder="예: 특별집회">' +
      '<button type="button" class="btn primary small" id="evTypeAddBtn" onclick="TG.events.addType()">추가</button>' +
      '</div>' +
      '<div class="ev-swatches" id="evNewSwatches">' + E.newSwatchesHtml() + '</div>' +
      '</div>';
    return '<div class="foot-note ev-types-note">이름과 색을 바꾸거나 종류를 추가·삭제할 수 있습니다. 삭제한 종류를 쓰던 일정은 <b>미분류</b>로 안전하게 표시됩니다.</div>' + rows + add;
  };
  E.refreshTypesBody = function () { var b = C.$('evTypesBody'); if (b) b.innerHTML = E.typesBodyHtml(); };
  E.openTypes = function () {
    if (!C.auth.isOfficer()) { C.toast('일정 종류 설정은 임원 이상만 할 수 있습니다.', 'info'); return; }
    var used = {};
    E.types().forEach(function (t) { used[t.color] = 1; });
    var free = E.PRESETS.filter(function (x) { return !used[x.color]; })[0];
    E._newColor = (free || E.PRESETS[0]).key;
    C.modal('⚙️ 일정 종류 설정', '<div id="evTypesBody">' + E.typesBodyHtml() + '</div>', { wide: true, id: 'evTypesModal' });
  };

  /* ---------------- 일정 데이터 ---------------- */
  E.all = function () {
    var raw = (C.data && C.data.together_events) || {};
    var out = [];
    for (var k in raw) {
      if (!Object.prototype.hasOwnProperty.call(raw, k)) continue;
      if (k.charAt(0) === '_') continue;              /* _types 등 메타 키는 일정이 아니다 */
      var v = raw[k];
      if (!v || typeof v !== 'object' || Array.isArray(v)) continue;
      if (typeof v.title !== 'string' || !C.isYmd(v.start)) continue;   /* 일정 형태가 아니면 제외 */
      out.push(Object.assign({ id: k }, v));
    }
    return out;
  };
  E.endsOn = function (ev) { return (ev && C.isYmd(ev.end)) ? ev.end : ((ev && ev.start) || ''); };
  E.isPast = function (ev, today) { var t = today || C.today(); var en = E.endsOn(ev); return !!en && en < t; };
  E.isOngoing = function (ev, today) { var t = today || C.today(); var st = ev.start || ''; var en = E.endsOn(ev); return !!st && st <= t && t <= en; };
  E.statusBadge = function (ev, today) {
    var t = today || C.today();
    var st = ev.start || '', en = E.endsOn(ev);
    if (!st) return null;
    if (en < t) return { cls: 'past', text: '지난 일정' };
    if (st <= t && t <= en) return st < t ? { cls: 'ongoing', text: '진행 중' } : { cls: 'today', text: '오늘' };
    var dd = C.diffDays(t, st);
    return { cls: 'upcoming', text: dd > 0 ? 'D-' + dd : 'D-day' };
  };
  E.sorted = function (list, today) {
    var t = today || C.today();
    var up = [], past = [];
    (list || []).forEach(function (ev) { (E.isPast(ev, t) ? past : up).push(ev); });
    up.sort(function (a, b) {
      return String(a.start || '').localeCompare(String(b.start || '')) || (a.createdAt || 0) - (b.createdAt || 0) || String(a.title || '').localeCompare(String(b.title || ''), 'ko');
    });
    past.sort(function (a, b) {
      return String(b.start || '').localeCompare(String(a.start || '')) || (b.createdAt || 0) - (a.createdAt || 0);
    });
    return up.concat(past);
  };
  /* 1223-17: 홈 '다가오는 일정 (2주)' — 오늘 ~ 오늘+14일과 겹치는 일정(종료일 >= 오늘, 시작일 <= 오늘+14)
     정렬: 진행 중(이미 시작해 오늘까지 이어지는) 일정 맨 앞 → 시작일 오름차순 → 생성순 */
  E.UPCOMING_DAYS = 14;
  E.upcoming = function (today, days) {
    var t = today || C.today();
    var span = (days == null) ? E.UPCOMING_DAYS : Number(days);
    if (!isFinite(span) || span < 0) span = E.UPCOMING_DAYS;
    var until = C.addDays(t, span);
    var list = E.all().filter(function (ev) {
      var en = E.endsOn(ev);
      return !!ev.start && ev.start <= until && en >= t;
    });
    list.sort(function (a, b) {
      var ao = (a.start < t && E.endsOn(a) >= t) ? 0 : 1, bo = (b.start < t && E.endsOn(b) >= t) ? 0 : 1;
      if (ao !== bo) return ao - bo;
      return String(a.start).localeCompare(String(b.start)) || (a.createdAt || 0) - (b.createdAt || 0) || String(a.title || '').localeCompare(String(b.title || ''), 'ko');
    });
    return list;
  };
  /* 홈의 다가오는 일정 항목 탭 → 교제록 › 일정 탭으로 이동해 해당 일정 카드 펼침·강조 */
  E.openFromHome = function (id) {
    C.ui.fellowshipType = 'events';
    if (C.saveRoute) C.saveRoute();
    if (C.app && C.app.go) C.app.go('fellowship');
    var has = !!id && E.all().some(function (ev) { return ev.id === id; });
    if (has) {
      try { E.goToCard(id); } catch (e) {}
    } else if (C.fellowship && C.fellowship.render) {
      C.fellowship.render(C.$('app'));
    }
  };
  E.checklistOf = function (ev) {
    var raw = ev && ev.checklist;
    if (raw && !Array.isArray(raw) && typeof raw === 'object') raw = Object.keys(raw).sort().map(function (k) { return raw[k]; });
    if (!Array.isArray(raw)) return [];
    var out = [];
    raw.forEach(function (x) {
      if (!x || typeof x !== 'object') return;
      var text = x.text != null ? x.text : (x.t != null ? x.t : '');
      var done = x.done != null ? !!x.done : !!x.d;
      out.push({ text: String(text), done: done });
    });
    return out;
  };
  E.filtered = function () {
    var st = E.state;
    var q = String(st.q || '').trim().toLowerCase();
    var list = E.all().filter(function (ev) {
      var t = E.typeOf(ev);
      if (st.typeId !== 'all') { if ((t.id || '') !== String(st.typeId)) return false; }
      if (q) {
        var chk = E.checklistOf(ev).map(function (x) { return x.text; }).join(' ');
        var hay = [ev.title, ev.place, ev.note, ev.time, t.name, chk, ev.author].join(' ').toLowerCase();
        if (hay.indexOf(q) < 0) return false;
      }
      return true;
    });
    return E.sorted(list);
  };

  /* ---------------- 달력 ---------------- */
  E.calYm = function () {
    var ym = String(E.state.ym || '');
    if (!/^\d{4}-\d{2}$/.test(ym)) { ym = C.today().slice(0, 7); E.state.ym = ym; }
    return ym;
  };
  E.calDays = function (ym) {
    var y = +ym.slice(0, 4), m = +ym.slice(5, 7);
    var firstDow = new Date(y, m - 1, 1).getDay();
    var lastDay = new Date(y, m, 0).getDate();
    var cells = [];
    for (var i = 0; i < firstDow; i++) cells.push(null);
    for (var d = 1; d <= lastDay; d++) cells.push(ym + '-' + pad(d));
    while (cells.length % 7) cells.push(null);
    return cells;
  };
  E.eventsOnDay = function (day, list) {
    if (!C.isYmd(day)) return [];
    return (list || E.filtered()).filter(function (ev) { return ev.start <= day && day <= E.endsOn(ev); });
  };
  /* 1223-18: 대한민국 공휴일 · 대체공휴일 (2026~2027, 우주항공청 월력요항·천문연 기준) */
  E.HOLIDAYS = {
    '2026-01-01': '신정', '2026-02-16': '설 연휴', '2026-02-17': '설날', '2026-02-18': '설 연휴',
    '2026-03-01': '3·1절', '2026-03-02': '대체(3·1)', '2026-05-01': '노동절',
    '2026-05-05': '어린이날', '2026-05-24': '부처님오신날', '2026-05-25': '대체(석탄)',
    '2026-06-06': '현충일', '2026-07-17': '제헌절', '2026-08-15': '광복절', '2026-08-17': '대체(광복)',
    '2026-09-24': '추석 연휴', '2026-09-25': '추석', '2026-09-26': '추석 연휴',
    '2026-10-03': '개천절', '2026-10-05': '대체(개천)', '2026-10-09': '한글날', '2026-12-25': '성탄절',
    '2027-01-01': '신정',
    '2027-02-06': '설 연휴', '2027-02-07': '설날', '2027-02-08': '설 연휴', '2027-02-09': '대체(설)',
    '2027-03-01': '3·1절',
    '2027-05-01': '노동절', '2027-05-03': '대체(노동절)',
    '2027-05-05': '어린이날', '2027-05-13': '부처님오신날',
    '2027-06-06': '현충일',
    '2027-07-17': '제헌절', '2027-07-19': '대체(제헌절)',
    '2027-08-15': '광복절', '2027-08-16': '대체(광복절)',
    '2027-09-14': '추석 연휴', '2027-09-15': '추석', '2027-09-16': '추석 연휴',
    '2027-10-03': '개천절', '2027-10-04': '대체(개천절)',
    '2027-10-09': '한글날', '2027-10-11': '대체(한글날)',
    '2027-12-25': '성탄절', '2027-12-27': '대체(성탄절)'
  };
  E.holidayOf = function (day) { return (day && E.HOLIDAYS[day]) ? E.HOLIDAYS[day] : ''; };
  E.calWeeks = function (ym) {
    var days = E.calDays(ym), out = [];
    for (var i = 0; i < days.length; i += 7) out.push(days.slice(i, i + 7));
    return out;
  };
  /* 한 주(7칸)에 겹치는 일정을 가로 막대로: colStart(1~7)·colSpan·lane(충돌 회피) · 좌우 이어짐(contL/contR) */
  E.calWeekBars = function (weekDays, list, ym) {
    var wk = weekDays || [], bars = [];
    (list || []).forEach(function (ev, idx) {
      var en = E.endsOn(ev), cols = [];
      wk.forEach(function (k, i) { if (k && ev.start <= k && k <= en) cols.push(i); });
      if (!cols.length) return;
      var c0 = cols[0], c1 = cols[cols.length - 1];
      var segFirst = wk[c0], segLast = wk[c1];
      bars.push({ ev: ev, idx: idx, colStart: c0 + 1, colSpan: c1 - c0 + 1, startK: segFirst, endK: segLast, contL: ev.start < segFirst, contR: en > segLast });
    });
    bars.sort(function (a, b) { return (a.colStart - b.colStart) || (b.colSpan - a.colSpan) || (a.idx - b.idx); });
    var lanes = [];
    bars.forEach(function (b) {
      var lane = 0;
      while (true) {
        if (!lanes[lane]) lanes[lane] = [];
        var occ = lanes[lane], clash = false;
        for (var c = b.colStart; c < b.colStart + b.colSpan; c++) if (occ[c]) clash = true;
        if (!clash) { for (var c2 = b.colStart; c2 < b.colStart + b.colSpan; c2++) occ[c2] = true; b.lane = lane; break; }
        lane++;
      }
    });
    return { bars: bars, laneCount: lanes.length };
  };
  E.toggleCal = function () {
    E.state.cal = !E.state.cal;
    if (E.state.cal) E.calYm();
    E.refreshList();
  };
  E.moveCal = function (d) {
    var ym = E.calYm(), y = +ym.slice(0, 4), m = +ym.slice(5, 7) + (Number(d) || 0);
    while (m < 1) { m += 12; y--; }
    while (m > 12) { m -= 12; y++; }
    E.state.ym = y + '-' + pad(m);
    E.refreshList();
  };

  /* ---------------- 카드 펼침/접힘 ---------------- */
  E.toggleCard = function (el) {
    var card = el && el.closest ? el.closest('.ev-card') : null; if (!card) return;
    var id = card.getAttribute('data-id');
    var detail = card.querySelector('.ev-card-detail');
    var isOpen = !card.classList.contains('open');
    if (isOpen) E.open[id] = true; else delete E.open[id];
    if (detail) detail.hidden = !isOpen;
    card.classList.toggle('open', isOpen);
    card.classList.toggle('collapsed', !isOpen);
    el.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
    var ch = el.querySelector('.ev-card-chev'); if (ch) ch.textContent = isOpen ? '▴' : '▾';
  };
  E.isCardOpen = function (id) { return !!E.open[id]; };

  /* ---------------- 목록/달력 HTML ---------------- */
  E.chipsHtml = function () {
    var types = E.types();
    var orphans = E.all().filter(function (ev) { return !E.typeById(ev.typeId); });
    var chips = [{ id: 'all', name: '전체' }].concat(types.map(function (t) { return { id: t.id, name: t.name, color: t.color }; }));
    if (orphans.length) chips.push({ id: '', name: '미분류', color: E.UNCLASSIFIED.color });
    if (E.state.typeId !== 'all' && !chips.some(function (c) { return c.id === E.state.typeId; })) E.state.typeId = 'all';
    return chips.map(function (c) {
      var on = E.state.typeId === c.id;
      return '<button type="button" class="chip ev-chip' + (on ? ' active' : '') + '" data-tid="' + C.esc(c.id) + '" aria-pressed="' + on + '" onclick="TG.events.setTypeFilter(\'' + E.jsq(c.id) + '\')">' +
        (c.color ? '<i class="ev-dot" style="background:' + C.esc(c.color) + '"></i>' : '') + C.esc(c.name) + '</button>';
    }).join('');
  };
  E.calHtml = function () {
    if (!E.state.cal) return '';
    var ym = E.calYm(), y = ym.slice(0, 4), m = +ym.slice(5, 7);
    var list = E.filtered(), today = C.today();
    var dowHead = C.DOW.map(function (n, i) {
      return '<div class="ev-cal-dow' + (i === 0 ? ' sun' : (i === 6 ? ' sat' : '')) + '">' + n + '</div>';
    }).join('');
    var weeksHtml = E.calWeeks(ym).map(function (wk, wi) {
      var daysHtml = wk.map(function (k) {
        if (!k) return '<div class="ev-cal-cell empty" aria-hidden="true"></div>';
        var evs = E.eventsOnDay(k, list), dow = C.dow(k), holi = E.holidayOf(k);
        var cls = 'ev-cal-cell' + (evs.length ? ' has-ev' : '') + (k === today ? ' today' : '') + (dow === 0 ? ' sun' : (dow === 6 ? ' sat' : '')) + (holi ? ' holiday' : '');
        return '<div class="' + cls + '" data-date="' + k + '"' + (evs.length ? ' role="button" tabindex="0"' : '') + ' onclick="TG.events.openDay(\'' + k + '\')">' +
          '<div class="ev-cal-num">' + (+k.slice(8, 10)) + '</div>' +
          (holi ? '<div class="ev-cal-holi" title="' + C.esc(holi) + '">' + C.esc(holi) + '</div>' : '') +
          '</div>';
      }).join('');
      var wb = E.calWeekBars(wk, list, ym);
      var lanesHtml = wb.bars.map(function (b) {
        var ev = b.ev, t = E.typeOf(ev), past = E.isPast(ev, today);
        var cls = 'ev-cal-bar' + (past ? ' past' : '') + (b.contL ? ' cont-l' : '') + (b.contR ? ' cont-r' : '');
        var style = 'grid-column:' + b.colStart + ' / span ' + b.colSpan + ';grid-row:' + (b.lane + 1) + ';background:' + C.esc(t.bg) + ';border-left-color:' + C.esc(t.color) + ';color:' + C.esc(t.color);
        return '<button type="button" class="' + cls + '" data-date="' + b.startK + '" data-eid="' + C.esc(ev.id) + '" data-start="' + b.startK + '" data-end="' + b.endK + '" data-colstart="' + b.colStart + '" data-colspan="' + b.colSpan + '" data-lane="' + b.lane + '" style="' + style + '" title="' + C.esc(t.name + ' · ' + (ev.title || '') + ' · ' + ev.start + (E.endsOn(ev) !== ev.start ? ' ~ ' + E.endsOn(ev) : '')) + '" onclick="event.stopPropagation();TG.events.openDay(\'' + b.startK + '\',\'' + E.jsq(ev.id) + '\')">' +
          C.esc(ev.title || '(제목 없음)') + '</button>';
      }).join('');
      return '<div class="ev-cal-week" data-week="' + wi + '">' +
        '<div class="ev-cal-days">' + daysHtml + '</div>' +
        (wb.bars.length ? '<div class="ev-cal-lanes" style="grid-template-rows:repeat(' + wb.laneCount + ',auto)">' + lanesHtml + '</div>' : '') +
        '</div>';
    }).join('');
    return '<div class="card ev-cal" id="evCal">' +
      '<div class="ev-cal-head">' +
      '<button type="button" class="btn ghost small ev-cal-nav" id="evCalPrev" aria-label="이전 달" onclick="TG.events.moveCal(-1)">◀</button>' +
      '<b class="ev-cal-label" id="evCalLabel">' + y + '년 ' + m + '월</b>' +
      '<button type="button" class="btn ghost small ev-cal-nav" id="evCalNext" aria-label="다음 달" onclick="TG.events.moveCal(1)">▶</button>' +
      '</div>' +
      '<div class="ev-cal-dows" id="evCalDows">' + dowHead + '</div>' +
      '<div class="ev-cal-grid" id="evCalGrid">' + weeksHtml + '</div>' +
      '<div class="foot-note">날짜 칸이나 일정 막대를 누르면 그날 일정을 한 번에 볼 수 있습니다.</div>' +
      '</div>';
  };

  E._chkHtml = function (ev, can) {
    var chk = E.checklistOf(ev);
    if (!chk.length && !can) return '';
    var idAttr = C.esc(ev.id), jsId = E.jsq(ev.id);
    var done = chk.filter(function (x) { return x.done; }).length;
    var rows = chk.map(function (x, i) {
      return '<div class="ev-chk-row' + (x.done ? ' done' : '') + '">' +
        '<label class="ev-chk-lab"><input type="checkbox" class="ev-chk-box" data-eid="' + idAttr + '" data-idx="' + i + '" id="evChkBox_' + idAttr + '_' + i + '"' + (x.done ? ' checked' : '') + (can ? '' : ' disabled') +
        (can ? ' onchange="TG.events.toggleCheck(\'' + jsId + '\',' + i + ',this.checked)"' : '') + '>' +
        '<span class="ev-chk-text">' + C.esc(x.text) + '</span></label>' +
        (can ? '<button type="button" class="mini-btn danger ev-chk-del" aria-label="체크 항목 삭제" onclick="TG.events.removeCheck(\'' + jsId + '\',' + i + ')">✕</button>' : '') +
        '</div>';
    }).join('');
    return '<div class="ev-chk" id="evChk_' + idAttr + '">' +
      '<div class="ev-chk-head"><span>✅ 준비 체크리스트</span>' + (chk.length ? '<span class="ev-chk-count">' + done + '/' + chk.length + '</span>' : '') + '</div>' +
      (chk.length ? '<div class="ev-chk-bar"><div class="ev-chk-fill" style="width:' + Math.round(done / chk.length * 100) + '%"></div></div>' : '') +
      rows +
      (can ? '<div class="field-with-btn ev-chk-add"><input class="input" id="evChkAdd_' + idAttr + '" type="text" placeholder="준비 항목 추가 (Enter)" onkeydown="if(event.key===\'Enter\'){event.preventDefault();TG.events.addCheck(\'' + jsId + '\')}"><button type="button" class="btn ghost small" onclick="TG.events.addCheck(\'' + jsId + '\')">＋ 추가</button></div>' : '') +
      '</div>';
  };

  E.cardHtml = function (ev, today, can) {
    var t = E.typeOf(ev);
    var todayS = today || C.today();
    var past = E.isPast(ev, todayS);
    var badge = E.statusBadge(ev, todayS);
    var en = E.endsOn(ev);
    var dateTxt = C.fmtShort(ev.start) + (en && en !== ev.start ? ' ~ ' + C.fmtShort(en) + ' (' + (C.diffDays(ev.start, en) + 1) + '일간)' : '');
    var open = !!E.open[ev.id];
    var idAttr = C.esc(ev.id), jsId = E.jsq(ev.id);
    var chk = E.checklistOf(ev);
    var acts = can
      ? '<span class="entry-acts ev-card-acts">' +
        '<button type="button" class="mini-btn" id="evEdit_' + idAttr + '" onclick="TG.events.openForm(\'' + jsId + '\')">✏️ 수정</button>' +
        '<button type="button" class="mini-btn" id="evCopy_' + idAttr + '" onclick="TG.events.openForm(null,\'' + jsId + '\')">📄 복사</button>' +
        '<button type="button" class="mini-btn danger" id="evDel_' + idAttr + '" onclick="TG.events.confirmDelete(\'' + jsId + '\')">🗑</button>' +
        '</span>'
      : '';
    return '<div class="card ev-card ' + (open ? 'open' : 'collapsed') + (past ? ' is-past' : '') + '" id="ev-card-' + idAttr + '" data-id="' + idAttr + '" data-eid="' + idAttr + '" data-type="' + C.esc(t.id) + '" style="border-left-color:' + C.esc(past ? '#94a3b8' : t.color) + '">' +
      '<button type="button" class="ev-card-sum" aria-expanded="' + (open ? 'true' : 'false') + '" onclick="TG.events.toggleCard(this)">' +
      '<span class="ev-card-sum-main">' +
      '<span class="ev-card-sumline">' +
      '<span class="ev-type-badge" style="background:' + C.esc(t.bg) + ';color:' + C.esc(t.color) + '"><i class="ev-dot" style="background:' + C.esc(t.color) + '"></i>' + C.esc(t.name) + '</span>' +
      (badge ? '<span class="ev-badge ' + badge.cls + '">' + C.esc(badge.text) + '</span>' : '') +
      '<span class="ev-card-date">📅 ' + dateTxt + '</span>' +
      (ev.time ? '<span class="ev-card-time">⏰ ' + C.esc(ev.time) + '</span>' : '') +
      '</span>' +
      '<span class="ev-card-title">' + C.esc(ev.title || '(제목 없음)') + '</span>' +
      '</span>' +
      '<span class="ev-card-chev" aria-hidden="true">' + (open ? '▴' : '▾') + '</span>' +
      '</button>' +
      '<div class="ev-card-detail"' + (open ? '' : ' hidden') + '>' +
      (ev.place ? '<div class="ev-card-meta">📍 ' + C.esc(ev.place) + '</div>' : '') +
      (ev.note ? '<div class="ev-card-note">' + C.esc(ev.note) + '</div>' : '') +
      E._chkHtml(ev, can) +
      '<div class="ev-card-foot-row"><span class="ev-card-foot">' + C.esc(ev.author || '') +
      (ev.updatedAt ? ' · 수정 ' + C.tsFmt(ev.updatedAt) : (ev.createdAt ? ' · ' + C.tsFmt(ev.createdAt) : '')) +
      '</span>' + acts + '</div>' +
      '</div>' +
      '</div>';
  };

  E.listHtml = function () {
    var list = E.filtered();
    var today = C.today();
    var can = C.auth.isOfficer();
    if (!list.length) {
      return '<div class="empty">' + ((E.state.q || E.state.typeId !== 'all') ? '검색·종류 조건에 맞는 일정이 없습니다.' : '아직 일정이 없습니다. 첫 일정을 추가해 보세요.') + '</div>';
    }
    return list.map(function (ev) { return E.cardHtml(ev, today, can); }).join('');
  };

  E.viewHtml = function () {
    var can = C.auth.isOfficer();
    var st = E.state;
    var count = E.filtered().length;
    return '<div class="card ev-section" id="evSection" data-etype="events">' +
      '<div class="card-head"><div><div class="card-title">📅 일정</div><div class="card-sub" id="evSub">교회·청년회·동행부 일정 · ' + count + '건</div></div>' +
      (can ? '' : '<span class="muted small">🔒 열람 전용</span>') + '</div>' +
      '<div class="ev-toolbar">' +
      '<input class="input ev-search" id="evQ" type="search" placeholder="🔍 제목·장소·내용 검색" value="' + C.esc(st.q) + '" oninput="TG.events.setQuery(this.value)">' +
      '<div class="ev-tools-row">' +
      '<button type="button" class="btn small ' + (st.cal ? 'primary' : 'ghost') + ' ev-cal-btn" id="evCalBtn" aria-pressed="' + (st.cal ? 'true' : 'false') + '" onclick="TG.events.toggleCal()">📆 달력</button>' +
      (can ? '<button type="button" class="btn ghost small ev-add-btn" id="evAddBtn" onclick="TG.events.openForm()">➕ 추가</button>' : '') +
      (can ? '<button type="button" class="btn ghost small ev-types-btn" id="evTypesBtn" onclick="TG.events.openTypes()">⚙️ 종류 설정</button>' : '') +
      '</div>' +
      '</div>' +
      '<div class="chip-row ev-filter" id="evFilter">' + E.chipsHtml() + '</div>' +
      '<div id="evCalWrap">' + (st.cal ? E.calHtml() : '') + '</div>' +
      '<div class="ev-list" id="evList">' + E.listHtml() + '</div>' +
      '</div>';
  };

  E.refreshList = function () {
    var sub = C.$('evSub'); if (sub) sub.textContent = '교회·청년회·동행부 일정 · ' + E.filtered().length + '건';
    var f = C.$('evFilter'); if (f) f.innerHTML = E.chipsHtml();
    var cw = C.$('evCalWrap'); if (cw) cw.innerHTML = E.state.cal ? E.calHtml() : '';
    var l = C.$('evList'); if (l) l.innerHTML = E.listHtml();
    var cb = C.$('evCalBtn');
    if (cb) { cb.classList.toggle('primary', !!E.state.cal); cb.classList.toggle('ghost', !E.state.cal); cb.setAttribute('aria-pressed', E.state.cal ? 'true' : 'false'); }
  };
  E.refresh = function () {
    if (C.ui && C.ui.tab === 'fellowship' && C.ui.fellowshipType === 'events') {
      if (C.fellowship && C.fellowship.render) C.fellowship.render(C.$('app'));
    } else if (C.app && C.app.render) C.app.render();
  };
  E.setQuery = function (v) { E.state.q = String(v == null ? '' : v); E.refreshList(); };
  E.setTypeFilter = function (id) {
    var v = String(id == null ? 'all' : id);
    if (v !== 'all' && v !== '' && !E.typeById(v)) v = 'all';
    E.state.typeId = v;
    E.refreshList();
  };

  /* ---------------- 날짜 팝업 (#evDaySheet) ---------------- */
  E._dayList = function (day, focusId) {
    var list = E.eventsOnDay(day, E.filtered());
    if (focusId) {
      var hit = null, rest = [];
      list.forEach(function (ev) { if (ev.id === focusId) hit = ev; else rest.push(ev); });
      if (hit) list = [hit].concat(rest);
    }
    return list;
  };
  E.daySheetHtml = function () {
    if (!E.day) return '';
    var day = E.day.day;
    var list = E._dayList(day, E.day.focusId);
    if (!list.length) return '';
    var today = C.today();
    var blocks = list.map(function (ev) {
      var t = E.typeOf(ev);
      var badge = E.statusBadge(ev, today);
      var en = E.endsOn(ev);
      var spanTxt = '📅 ' + C.fmtShort(ev.start) + (en && en !== ev.start ? ' ~ ' + C.fmtShort(en) + ' (' + (C.diffDays(ev.start, en) + 1) + '일간)' : '');
      var chk = E.checklistOf(ev);
      var chkHtml = '';
      if (chk.length) {
        var done = chk.filter(function (x) { return x.done; }).length;
        chkHtml = '<div class="ev-day-chk"><div class="ev-day-chk-head">✅ 준비 체크리스트 ' + done + '/' + chk.length + '</div>' +
          chk.map(function (x) { return '<div class="ev-day-chk-item' + (x.done ? ' done' : '') + '">' + (x.done ? '☑' : '☐') + ' ' + C.esc(x.text) + '</div>'; }).join('') + '</div>';
      }
      return '<div class="card ev-day-item" data-eid="' + C.esc(ev.id) + '" style="border-left-color:' + C.esc(t.color) + '">' +
        '<div class="ev-day-top">' +
        '<span class="ev-type-badge" style="background:' + C.esc(t.bg) + ';color:' + C.esc(t.color) + '"><i class="ev-dot" style="background:' + C.esc(t.color) + '"></i>' + C.esc(t.name) + '</span>' +
        (badge ? '<span class="ev-badge ' + badge.cls + '">' + C.esc(badge.text) + '</span>' : '') +
        '<button type="button" class="btn small ghost ev-day-go" aria-label="일정 카드로 이동" onclick="TG.events.goToCard(\'' + E.jsq(ev.id) + '\')">카드로 이동 ↓</button>' +
        '</div>' +
        '<div class="ev-day-title">' + C.esc(ev.title || '(제목 없음)') + '</div>' +
        '<div class="ev-day-line">' + spanTxt + '</div>' +
        (ev.time ? '<div class="ev-day-line">⏰ ' + C.esc(ev.time) + '</div>' : '') +
        (ev.place ? '<div class="ev-day-line">📍 ' + C.esc(ev.place) + '</div>' : '') +
        (ev.note ? '<div class="ev-day-note">' + C.esc(ev.note) + '</div>' : '') +
        chkHtml +
        '</div>';
    }).join('');
    return '<div class="sheet-bg ev-day-bg modal-enter" id="evDaySheet" onclick="if(event.target===this)TG.events.closeDay()">' +
      '<div class="sheet-box ev-day-box modal-enter" role="dialog" aria-modal="true" aria-label="날짜별 일정">' +
      '<div class="sheet-head"><div class="sheet-title" id="evDayTitle">📅 ' + C.fmtDay(day) + ' 일정' + (list.length > 1 ? ' <span class="ev-day-count">' + list.length + '건</span>' : '') + '</div>' +
      '<button type="button" class="icon-btn sheet-close" id="evDayCloseBtn" aria-label="닫기" onclick="TG.events.closeDay()">✕</button></div>' +
      (E.holidayOf(day) ? '<div class="ev-day-holi-row"><span class="ev-holi-badge" id="evDayHoliday">🎉 ' + C.esc(E.holidayOf(day)) + '</span></div>' : '') +
      '<div class="sheet-body" id="evDayBody">' + blocks + '</div>' +
      '</div></div>';
  };
  E.openDay = function (day, focusId) {
    if (!C.isYmd(day)) return;
    var list = E._dayList(day, focusId);
    if (!list.length) return;
    var wasOpen = !!E.day && !!C.$('evDaySheet');
    E.day = { day: day, focusId: focusId || '' };
    var root = C.$('evDayRoot');
    if (!root) { root = document.createElement('div'); root.id = 'evDayRoot'; (document.body || document.documentElement).appendChild(root); }
    root.innerHTML = E.daySheetHtml();
    try { document.body.classList.add('sheet-open'); } catch (e) {}
    if (!wasOpen && !(C._hasLayer && C._hasLayer('ev:day'))) C.pushLayer({ id: 'ev:day', close: function () { E._closeDayNow(); } });
  };
  E.closeDay = function () {
    if (!E.day) return;
    var layer = C.dropLayer ? C.dropLayer('ev:day') : null;
    if (layer && C._releaseHistory) C._releaseHistory(layer);
    E._closeDayNow();
  };
  E._closeDayNow = function () {
    var root = C.$('evDayRoot'); if (root) root.innerHTML = '';
    E.day = null;
    try { document.body.classList.remove('sheet-open'); } catch (e) {}
  };
  E.goToCard = function (id) {
    var exists = E.all().some(function (ev) { return ev.id === id; });
    if (!exists) { E.closeDay(); return false; }
    E.closeDay();
    E.open[id] = true;
    var visible = E.filtered().some(function (ev) { return ev.id === id; });
    if (!visible) {
      E.state.q = '';
      if (E.state.typeId !== 'all') {
        var ev = E.all().filter(function (x) { return x.id === id; })[0];
        if (E.typeOf(ev).id !== E.state.typeId) E.state.typeId = 'all';
      }
    }
    E.refresh();
    var card = C.$('ev-card-' + id);
    if (!card) return false;
    try { if (card.scrollIntoView) card.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (e) {}
    try {
      card.classList.remove('ev-flash'); void card.offsetWidth; card.classList.add('ev-flash');
      setTimeout(function () { try { card.classList.remove('ev-flash'); } catch (e) {} }, 1900);
    } catch (e) {}
    return true;
  };

  /* ---------------- 일정 추가 · 수정 · 복사 폼 ---------------- */
  E.chkRowHtml = function (text, done) {
    return '<div class="ev-chk-edit-row" data-done="' + (done ? '1' : '0') + '">' +
      '<input class="input ev-chk-edit" type="text" placeholder="준비 항목" value="' + C.esc(text || '') + '">' +
      '<button type="button" class="mini-btn danger ev-chk-row-del" aria-label="항목 삭제" onclick="TG.events.formRemoveRow(this)">✕</button></div>';
  };
  E.formAddRow = function (text, done) {
    var box = C.$('evChkRows'); if (!box) return;
    var div = document.createElement('div');
    div.innerHTML = E.chkRowHtml(text || '', !!done);
    var row = div.firstChild;
    if (!row) return;
    box.appendChild(row);
    if (text === undefined) { var inp = row.querySelector('.ev-chk-edit'); if (inp) { try { inp.focus(); } catch (e) {} } }
  };
  E.formRemoveRow = function (btn) {
    var row = btn && btn.closest ? btn.closest('.ev-chk-edit-row') : null;
    if (row && row.parentNode) row.parentNode.removeChild(row);
  };
  E._collectChecklist = function () {
    var box = C.$('evChkRows');
    if (!box) return (E.form && E.form.checklist ? E.form.checklist.slice() : []);
    var rows = box.querySelectorAll('.ev-chk-edit-row'), out = [];
    for (var i = 0; i < rows.length; i++) {
      var inp = rows[i].querySelector('.ev-chk-edit');
      var txt = inp ? String(inp.value || '').trim() : '';
      if (!txt) continue;
      out.push({ text: txt, done: rows[i].getAttribute('data-done') === '1' });
    }
    return out;
  };
  E.openForm = function (id, copyFrom) {
    if (!C.auth.isOfficer()) { C.toast('일정 추가·수정은 임원 이상만 할 수 있습니다.', 'info'); return; }
    var src = null, isCopy = false;
    var raw = C.data.together_events || {};
    if (copyFrom) { src = raw[copyFrom] || null; isCopy = !!src; if (!src) { C.toast('일정을 찾을 수 없습니다.', 'error'); return; } }
    else if (id) { src = raw[id] || null; if (!src) { C.toast('일정을 찾을 수 없습니다.', 'error'); return; } }
    var types = E.types();
    var curType = (src && E.typeById(src.typeId)) ? src.typeId : ((E.state.typeId !== 'all' && E.typeById(E.state.typeId)) ? E.state.typeId : (types[0] ? types[0].id : ''));
    var title = src ? (src.title || '') + (isCopy ? ' (복사)' : '') : '';
    var start = (src && C.isYmd(src.start)) ? src.start : C.today();
    var end = (src && C.isYmd(src.end) && src.end !== src.start) ? src.end : '';
    var checklist = E.checklistOf(src || {}).map(function (x) { return { text: x.text, done: isCopy ? false : x.done }; });
    E.form = { id: isCopy ? null : (id || null), copyFrom: copyFrom || null, checklist: checklist };
    var typeSel = types.length
      ? '<label class="cfg-lab">일정 종류<select class="input" id="evType">' + types.map(function (t) {
        return '<option value="' + C.esc(t.id) + '"' + (t.id === curType ? ' selected' : '') + '>' + C.esc(t.name) + '</option>';
      }).join('') + '</select></label>'
      : '<label class="cfg-lab">일정 종류<span class="muted small ev-no-type">종류 없음 (⚙️ 종류 설정에서 추가)</span></label>';
    var html = '' +
      '<div class="form-grid">' +
      typeSel +
      '<label class="cfg-lab">시간 (선택)<input class="input" id="evTime" type="time" value="' + C.esc(src && src.time ? src.time : '') + '"></label>' +
      '</div>' +
      '<label class="flabel" for="evTitle">제목</label>' +
      '<input class="input" id="evTitle" type="text" placeholder="예: 청년회 겨울 수련회" value="' + C.esc(title) + '">' +
      '<div class="form-grid">' +
      '<label class="cfg-lab">시작일<input class="input" id="evStart" type="date" value="' + C.esc(start) + '"></label>' +
      '<label class="cfg-lab">종료일 (여러 날 · 선택)<input class="input" id="evEnd" type="date" value="' + C.esc(end) + '"></label>' +
      '</div>' +
      '<label class="flabel" for="evPlace">장소 (선택)</label>' +
      '<input class="input" id="evPlace" type="text" placeholder="예: 교회 2층 청년부실" value="' + C.esc(src ? (src.place || '') : '') + '">' +
      '<label class="flabel" for="evNote">내용 / 메모 (선택)</label>' +
      '<textarea class="input textarea" id="evNote" rows="4" placeholder="일정 안내, 준비할 것, 참고 사항">' + C.esc(src ? (src.note || '') : '') + '</textarea>' +
      '<div class="flabel">✅ 준비 체크리스트 <span class="muted small">항목을 추가해 두면 일정 카드에서 바로 체크할 수 있습니다</span></div>' +
      '<div id="evChkRows">' + checklist.map(function (x) { return E.chkRowHtml(x.text, x.done); }).join('') + '</div>' +
      '<button type="button" class="mini-btn ev-chk-row-add" id="evChkAddRowBtn" onclick="TG.events.formAddRow()">＋ 항목 추가</button>' +
      '<div class="modal-actions"><button type="button" class="btn ghost" onclick="TG.closeModal()">취소</button>' +
      '<button type="button" class="btn primary" id="evFormSaveBtn" onclick="TG.events.saveForm()">' + (E.form.id ? '수정 저장' : '저장') + '</button></div>';
    C.modal((isCopy ? '📄 일정 복사' : (E.form.id ? '✏️ 일정 수정' : '➕ 일정 추가')), html, {
      wide: true, id: 'evFormModal',
      onClose: function () { E.form = null; }
    });
  };
  E.saveForm = async function () {
    try {
      if (!C.auth.isOfficer()) { C.toast('일정 추가·수정은 임원 이상만 할 수 있습니다.', 'info'); return; }
      if (!E.form) return;
      var me = C.auth.me(); if (!me) throw new Error('로그인이 필요합니다.');
      var title = C.val('evTitle'), start = C.val('evStart'), end = C.val('evEnd');
      var time = C.val('evTime'), place = C.val('evPlace'), note = C.val('evNote');
      var types = E.types();
      var typeId = types.length ? C.val('evType') : '';
      if (typeId && !E.typeById(typeId)) typeId = types.length ? types[0].id : '';
      if (!title) throw new Error('제목을 입력하세요.');
      if (!C.isYmd(start)) throw new Error('시작일을 선택하세요.');
      if (end && !C.isYmd(end)) throw new Error('종료일을 올바르게 선택하세요.');
      if (end && end < start) throw new Error('종료일은 시작일보다 빠를 수 없습니다.');
      if (time && !/^\d{2}:\d{2}$/.test(time)) time = '';
      var checklist = E._collectChecklist();
      var id = E.form ? E.form.id : null;
      var btn = C.$('evFormSaveBtn'); if (btn) btn.disabled = true;
      if (id) {
        await C.db.patch(E.PATH + '/' + id, {
          title: title, typeId: typeId, start: start, end: (end && end !== start) ? end : '',
          time: time, place: place, note: note, checklist: checklist,
          updatedAt: Date.now(), updatedBy: me.name || me.id
        });
        C.toast('일정이 수정되었습니다.', 'success');
      } else {
        var rec = {
          title: title, typeId: typeId, start: start, end: (end && end !== start) ? end : '',
          time: time, place: place, note: note, checklist: checklist,
          author: me.name || me.id, authorKey: me.key, createdAt: Date.now()
        };
        var key = await C.db.post(E.PATH, rec);
        if (key) E.open[key] = true;
        C.toast('일정이 저장되었습니다.', 'success');
      }
      E.form = null;
      C.closeModal();
      E.refresh();
    } catch (e) {
      if (!e.code) C.toast(e.message || '오류', 'error');
      var b = C.$('evFormSaveBtn'); if (b) b.disabled = false;
    }
  };
  E.confirmDelete = function (id) {
    if (!C.auth.isOfficer()) { C.toast('일정 삭제는 임원 이상만 할 수 있습니다.', 'info'); return; }
    C.confirmBox('이 일정을 삭제할까요? 삭제하면 되돌릴 수 없습니다.', async function () {
      try {
        delete E.open[id];
        await C.db.del(E.PATH + '/' + id);
        C.toast('일정이 삭제되었습니다.');
        E.refresh();
      } catch (e) {}
    });
  };

  /* ---------------- 체크리스트 (카드에서 바로) ---------------- */
  E.toggleCheck = function (id, idx, checked) {
    if (!C.auth.isOfficer()) { C.toast('체크리스트는 임원 이상만 수정할 수 있습니다.', 'info'); return; }
    var ev = (C.data.together_events || {})[id]; if (!ev) return;
    var arr = E.checklistOf(ev);
    idx = Number(idx);
    if (!(idx >= 0 && idx < arr.length)) return;
    arr[idx] = { text: arr[idx].text, done: !!checked };
    var p = C.db.set(E.PATH + '/' + id + '/checklist', arr);
    if (p && p.catch) p.catch(function () {});
  };
  E.addCheck = function (id) {
    if (!C.auth.isOfficer()) { C.toast('체크리스트는 임원 이상만 수정할 수 있습니다.', 'info'); return; }
    var inp = C.$('evChkAdd_' + id); if (!inp) return;
    var texts = String(inp.value || '').split(',').map(function (s) { return s.trim(); }).filter(Boolean);
    if (!texts.length) return;
    var ev = (C.data.together_events || {})[id]; if (!ev) return;
    var arr = E.checklistOf(ev);
    texts.forEach(function (t) { arr.push({ text: t, done: false }); });
    inp.value = '';
    var p = C.db.set(E.PATH + '/' + id + '/checklist', arr);
    if (p && p.catch) p.catch(function () {});
  };
  E.removeCheck = function (id, idx) {
    if (!C.auth.isOfficer()) { C.toast('체크리스트는 임원 이상만 수정할 수 있습니다.', 'info'); return; }
    var ev = (C.data.together_events || {})[id]; if (!ev) return;
    var arr = E.checklistOf(ev);
    idx = Number(idx);
    if (!(idx >= 0 && idx < arr.length)) return;
    arr.splice(idx, 1);
    var p = C.db.set(E.PATH + '/' + id + '/checklist', arr);
    if (p && p.catch) p.catch(function () {});
  };
})();
