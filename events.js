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

  /* 1225-86: 일정·교제 › 일정 달력은 기본 펼침(cal: true). 접기는 사용자가 📆 달력 버튼을 눌렀을 때만(같은 세션 새로고침 복원은 그대로) */
  E.state = { q: '', typeId: 'all', typeIds: [], cal: true, ym: '' }; /* typeIds: 눌러서 고른 분류들(빈 배열=전체 표시) */
  E.form = null;
  E.open = {};      /* 펼침 상태(기본 접힘) 카드 id별 기억 */
  E.day = null;     /* { day, focusId } — 날짜 팝업 */
  E._newColor = 'blue';
  /* 1223-19: 반복 일정 선택지·전개 상한(무한 루프 방지 max 200건) */
  E.REPEATS = [
    { id: 'none', label: '반복 안 함' },
    { id: 'weekly', label: '매주' },
    { id: 'biweekly', label: '격주' },
    { id: 'monthly', label: '매월' },
    { id: 'yearly', label: '매년' }
  ];
  E.MAX_OCCURRENCES = 200;
  E._calAnim = '';  /* 달력 슬라이드 방향('next'|'prev') — 다음 렌더에서 소비 */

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
  E.typeOf = function (ev) {
    /* 1225-79: 구역모임 일정은 종류와 무관하게 「교회」 태그로 일관 표시 */
    if (E.isDistrictMeeting(ev)) {
      var ch = E.typeById('church');
      if (ch) return ch;
      return { id: 'church', name: '교회', color: '#2563eb', bg: '#dbeafe' };
    }
    return E.typeById(ev && ev.typeId) || E.UNCLASSIFIED;
  };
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
    E.state.typeIds = (E.state.typeIds || []).filter(function (x) { return x !== id; });
    E.state.typeId = E.state.typeIds.length === 1 ? E.state.typeIds[0] : 'all';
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
  /* ---------------- 1225-79: 구역(구역모임) — 부서원 구역 · 동적 구역 집합 · 구역모임 필터/교회 태그 ---------------- */
  E.DISTRICTS = ['11구역', '12구역', '13구역', '21구역', '22구역', '23구역', '31구역', '32구역', '33구역'];
  E.normDistrict = function (v) {
    var s = String(v == null ? '' : v).trim().replace(/\s+/g, '');
    if (!s) return '';
    var m = /^(\d{1,2})구역$/.exec(s);
    if (m) return String(Number(m[1])) + '구역';
    if (/^\d{1,2}$/.test(s)) return String(Number(s)) + '구역';
    return s;
  };
  /* 일정의 구역: district 필드 우선, 없으면 제목·메모의 'N구역' 패턴에서 자동 감지 (순수 헬퍼) */
  E.detectDistrict = function (ev) {
    if (!ev || typeof ev !== 'object') return '';
    var d = E.normDistrict(ev.district);
    if (d) return d;
    var txt = String(ev.title || '') + ' ' + String(ev.note || '');
    var m = /(?:^|[^0-9])(\d{1,2})\s*구역/.exec(txt);
    return m ? (String(Number(m[1])) + '구역') : '';
  };
  E.isDistrictMeeting = function (ev) { return !!E.detectDistrict(ev); };
  /* 우리 부서원(활성)이 속한 구역 집합 — 하드코딩 금지 · 부서원 district 가 추가/변경되면 자동 반영 */
  E.ourDistricts = function () {
    var src = (C.data && C.data.together_members) || {}, set = {}, out = [];
    for (var k in src) {
      if (!Object.prototype.hasOwnProperty.call(src, k)) continue;
      var m = src[k]; if (!m || typeof m !== 'object') continue;
      if (m.active === false) continue;
      var d = E.normDistrict(m.district);
      if (d && !set[d]) { set[d] = 1; out.push(d); }
    }
    out.sort(function (a, b) { return (parseInt(a, 10) || 0) - (parseInt(b, 10) || 0) || a.localeCompare(b, 'ko'); });
    return out;
  };
  /* 우리 부서원이 속하지 않은 구역의 구역모임인가 — 일반 일정은 항상 false · 부서원 구역이 하나도 없으면 방어적으로 false */
  E.isHiddenEvent = function (ev) {
    var d = E.detectDistrict(ev);
    if (!d) return false;
    var ours = E.ourDistricts();
    if (!ours.length) return false;
    return ours.indexOf(d) < 0;
  };
  E.visibleEvents = function (list) { return (list || []).filter(function (ev) { return !E.isHiddenEvent(ev); }); };
  /* 구역 소속 동행부 부서원 (활성 · 장기결석 포함, 앱 순서대로) */
  E.membersOfDistrict = function (d) {
    d = E.normDistrict(d); if (!d) return [];
    var A = C.attendance, list = (A && A.members) ? A.members(false) : [];
    return list.filter(function (m) { return E.normDistrict(m.district) === d; });
  };
  /* 구역모임 일정 목록 — 다가오는 일정 우선(오늘 이후), 지난 일정은 최근 순 */
  E.districtEvents = function (d) {
    d = E.normDistrict(d); if (!d) return { upcoming: [], past: [] };
    var today = C.today(), up = [], past = [];
    E.all().forEach(function (ev) {
      if (E.detectDistrict(ev) !== d) return;
      var dv = E.cardEvent(ev, today);
      if (E.endsOn(dv) < today) past.push({ ev: ev, dv: dv }); else up.push({ ev: ev, dv: dv });
    });
    up.sort(function (a, b) { return String(a.dv.start || '').localeCompare(String(b.dv.start || '')) || (a.ev.createdAt || 0) - (b.ev.createdAt || 0); });
    past.sort(function (a, b) { return String(b.dv.start || '').localeCompare(String(a.dv.start || '')) || (b.ev.createdAt || 0) - (a.ev.createdAt || 0); });
    return { upcoming: up, past: past };
  };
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
  /* 1223-19: 반복 일정 카드·정렬용 — 오늘 이후(또는 오늘 진행 중인) 다음 회차를 대표로 삼는다.
     반복 없음은 원본 그대로. 모든 회차가 지났으면 원본(지난 일정)을 돌려준다. */
  E.cardEvent = function (ev, today) {
    if (E.repeatOf(ev) === 'none') return ev;
    var t = today || C.today();
    var list = E.expandEvent(ev, { rangeStart: t, rangeEnd: E.repeatHorizon(ev) });
    for (var i = 0; i < list.length; i++) if (E.endsOn(list[i]) >= t) return list[i];
    return ev;
  };
  E.sorted = function (list, today) {
    var t = today || C.today();
    var up = [], past = [];
    (list || []).forEach(function (ev) { (E.isPast(E.cardEvent(ev, t), t) ? past : up).push(ev); });
    up.sort(function (a, b) {
      return String(E.cardEvent(a, t).start || '').localeCompare(String(E.cardEvent(b, t).start || '')) || (a.createdAt || 0) - (b.createdAt || 0) || String(a.title || '').localeCompare(String(b.title || ''), 'ko');
    });
    past.sort(function (a, b) {
      return String(E.cardEvent(b, t).start || '').localeCompare(String(E.cardEvent(a, t).start || '')) || (b.createdAt || 0) - (a.createdAt || 0);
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
    /* 1223-19: 반복 일정은 가상 인스턴스로 전개해 2주 범위에 걸치는 회차를 모두 표시 */
    var list = E.expand(E.visibleEvents(E.all()), { rangeStart: t, rangeEnd: until }).filter(function (ev) {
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
  /* 1225-64 → 1225-67: 일정 제목 표시 헬퍼
     · 머리말 뒤 추가글은 괄호 형식으로 정규화 — '임원교제 동계준비'/'임원교제(최)' → '임원교제 (동계준비)'/'임원교제 (최)'
       (이미 '임원교제 (동계준비)' 면 그대로. 원본 ev.title 은 절대 수정하지 않는다)
     · 1225-67: 일정 교제 내용(ev.fellowshipNote)은 화면 표시에 절대 붙이지 않는다 — 달력 칸·일정 카드·날짜 팝업·홈 다가오는 일정·
       불러오기 모달·연동 박스·월간교제록 모두 머리말 (추가글) 제목만 보인다(교제 내용은 부서교제록 포스터에서만 확인·수정). */
  E.displayTitle = function (ev) {
    if (!ev) return '(제목 없음)';
    var raw = String(ev.title == null ? '' : ev.title).trim();
    var rawTitle = raw || '(제목 없음)';
    if (C.fellowship && C.fellowship.parseEventTitle) {
      var parsed = C.fellowship.parseEventTitle({ title: raw });
      if (parsed && parsed.kind) {
        var extra = String(parsed.extra || '').trim();
        return (C.fellowship.composeEventTitle) ? C.fellowship.composeEventTitle(parsed.kind, extra) : rawTitle;
      }
    }
    return rawTitle;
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
      if (E.isHiddenEvent(ev)) return false;   /* 1225-79: 우리 부서원이 속한 구역의 구역모임만 표시 */
      var t = E.typeOf(ev);
      if (st.typeIds && st.typeIds.length) { if (st.typeIds.indexOf(t.id || '') < 0) return false; }
      if (q) {
        var chk = E.checklistOf(ev).map(function (x) { return x.text; }).join(' ');
        var hay = [ev.title, E.displayTitle(ev), ev.place, ev.note, ev.time, t.name, chk, ev.author].join(' ').toLowerCase();
        if (hay.indexOf(q) < 0) return false;
      }
      return true;
    });
    return E.sorted(list);
  };

  /* ---------------- 1223-19: 반복 일정 (repeat / repeatUntil) 가상 전개 ---------------- */
  function addMonthsClamped(ymd, k) {
    var y = +ymd.slice(0, 4), m = (+ymd.slice(5, 7)) - 1 + k, d = +ymd.slice(8, 10);
    var last = new Date(y, m + 1, 0).getDate();
    return C.ymd(new Date(y, m, Math.min(d, last)));
  }
  E.repeatOf = function (ev) {
    var r = ev && ev.repeat ? String(ev.repeat) : 'none';
    return (r === 'weekly' || r === 'biweekly' || r === 'monthly' || r === 'yearly') ? r : 'none';
  };
  E.repeatLabel = function (r) {
    for (var i = 0; i < E.REPEATS.length; i++) if (E.REPEATS[i].id === r) return E.REPEATS[i].label;
    return '';
  };
  E.repeatUntilOf = function (ev) { return (ev && C.isYmd(ev.repeatUntil)) ? ev.repeatUntil : ''; };
  E.repeatOccStart = function (start, repeat, k) {
    k = Number(k) || 0;
    if (k <= 0) return start;
    if (repeat === 'weekly') return C.addDays(start, 7 * k);
    if (repeat === 'biweekly') return C.addDays(start, 14 * k);
    if (repeat === 'monthly') return addMonthsClamped(start, k);
    if (repeat === 'yearly') return addMonthsClamped(start, 12 * k);
    return '';
  };
  /* 반복 전개 범위: repeatUntil이 있으면 그날까지(포함), 없으면 기본 1년치(시작일+1년) — 표시 범위(rangeEnd)가 더 멀면 그 범위까지 */
  E.repeatHorizon = function (ev, opts) {
    var until = E.repeatUntilOf(ev);
    if (until) return until;
    var base = addMonthsClamped(ev.start, 12);
    var re = (opts && C.isYmd(opts.rangeEnd)) ? opts.rangeEnd : '';
    return (re && re > base) ? re : base;
  };
  /* 원본 일정 1건 → 가상 인스턴스 배열 (최대 200건 상한 · 무한 루프 방지) */
  E.expandEvent = function (ev, opts) {
    var rep = E.repeatOf(ev);
    if (rep === 'none' || !C.isYmd(ev.start)) return [ev];
    opts = opts || {};
    var rs = C.isYmd(opts.rangeStart) ? opts.rangeStart : '';
    var re = C.isYmd(opts.rangeEnd) ? opts.rangeEnd : '';
    var until = E.repeatHorizon(ev, opts);
    var spanDays = Math.max(0, C.diffDays(ev.start, E.endsOn(ev)));
    var out = [];
    for (var k = 0; k < E.MAX_OCCURRENCES; k++) {
      var occStart = E.repeatOccStart(ev.start, rep, k);
      if (!C.isYmd(occStart) || occStart > until) break;
      var occEnd = spanDays > 0 ? C.addDays(occStart, spanDays) : occStart;
      if (re && occStart > re) break;
      if (rs && occEnd < rs) continue;
      out.push(Object.assign({}, ev, { start: occStart, end: (spanDays > 0 ? occEnd : ''), _occ: occStart, _repeat: rep }));
    }
    return out;
  };
  E.expand = function (list, opts) {
    var out = [];
    (list || []).forEach(function (ev) {
      var arr = E.expandEvent(ev, opts);
      for (var i = 0; i < arr.length; i++) out.push(arr[i]);
    });
    return out;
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
    if (C.saveRoute) C.saveRoute();
    E.refreshList();
  };
  E.moveCal = function (d) {
    d = Number(d) || 0;
    var ym = E.calYm(), y = +ym.slice(0, 4), m = +ym.slice(5, 7) + d;
    while (m < 1) { m += 12; y--; }
    while (m > 12) { m -= 12; y++; }
    E.state.ym = y + '-' + pad(m);
    E._calAnim = d > 0 ? 'next' : (d < 0 ? 'prev' : '');
    if (C.saveRoute) C.saveRoute();
    E.refreshList();
  };
  /* 1223-19: 달력 좌우 스와이프 — 왼쪽 밀기 = 다음 달, 오른쪽 밀기 = 이전 달 */
  E.swipeCal = function (dir) {
    if (!E.state.cal) return false;
    E.moveCal((Number(dir) < 0) ? -1 : 1);
    return true;
  };
  /* 1223-19: '오늘' 버튼 — 이번 달로 즉시 이동 + 오늘 칸 강조 */
  E.goToday = function () {
    var t = C.today(), ym = t.slice(0, 7), cur = E.calYm();
    E._calAnim = ym === cur ? '' : (ym > cur ? 'next' : 'prev');
    E.state.ym = ym;
    if (C.saveRoute) C.saveRoute();
    E.refreshList();
    try {
      var cell = document.querySelector('#evCal .ev-cal-cell.today');
      if (cell) {
        cell.classList.add('today-flash');
        if (cell.scrollIntoView) cell.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        setTimeout(function () { try { cell.classList.remove('today-flash'); } catch (e) {} }, 1400);
      }
    } catch (e) {}
    return ym;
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
    var orphans = E.all().filter(function (ev) { return !E.typeOf(ev).id; });
    var chips = [{ id: 'all', name: '전체' }].concat(types.map(function (t) { return { id: t.id, name: t.name, color: t.color }; }));
    if (orphans.length) chips.push({ id: '', name: '미분류', color: E.UNCLASSIFIED.color });
    var sel = (E.state.typeIds || []).filter(function (id) { return chips.some(function (c) { return c.id === id; }); });
    E.state.typeIds = sel;
    E.state.typeId = sel.length === 1 ? sel[0] : 'all';
    return chips.map(function (c) {
      var on = c.id === 'all' ? !sel.length : sel.indexOf(c.id) >= 0;
      var dim = sel.length && !on;
      return '<button type="button" class="chip ev-chip' + (on ? ' active' : '') + (dim ? ' dim' : '') + '" data-tid="' + C.esc(c.id) + '" aria-pressed="' + on + '" title="' + C.esc(c.name) + '" onclick="TG.events.toggleTypeFilter(\'' + E.jsq(c.id) + '\')">' +
        (c.color ? '<i class="ev-dot" style="background:' + C.esc(c.color) + '"></i>' : '') + '<span class="ev-chip-name">' + C.esc(c.name) + '</span></button>';
    }).join('');
  };
  E.calHtml = function (anim) {
    if (!E.state.cal) return '';
    var ym = E.calYm(), y = ym.slice(0, 4), m = +ym.slice(5, 7);
    var can = C.auth.isOfficer();
    var cells = E.calDays(ym), firstK = '', lastK = '';
    for (var ci = 0; ci < cells.length; ci++) { if (cells[ci]) { if (!firstK) firstK = cells[ci]; lastK = cells[ci]; } }
    /* 1223-19: 반복 일정을 표시 달력 전체 범위까지 가상 전개해 막대·칸에 표시 */
    var list = E.expand(E.filtered(), { rangeStart: firstK, rangeEnd: lastK }), today = C.today();
    var slide = (anim === 'next' || anim === 'prev') ? (' ev-cal-slide-' + anim) : '';
    var dowHead = C.DOW.map(function (n, i) {
      return '<div class="ev-cal-dow' + (i === 0 ? ' sun' : (i === 6 ? ' sat' : '')) + '">' + n + '</div>';
    }).join('');
    var weeksHtml = E.calWeeks(ym).map(function (wk, wi) {
      var wkHoli = wk.some(function (k) { return !!k && !!E.holidayOf(k); });
      var daysHtml = wk.map(function (k) {
        if (!k) return '<div class="ev-cal-cell empty" aria-hidden="true"></div>';
        var evs = E.eventsOnDay(k, list), dow = C.dow(k), holi = E.holidayOf(k);
        var cls = 'ev-cal-cell' + (evs.length ? ' has-ev' : '') + (!evs.length && can ? ' can-add' : '') + (k === today ? ' today' : '') + (dow === 0 ? ' sun' : (dow === 6 ? ' sat' : '')) + (holi ? ' holiday' : '');
        return '<div class="' + cls + '" data-date="' + k + '"' + ((evs.length || can) ? ' role="button" tabindex="0"' : '') + ' onclick="TG.events.openDay(\'' + k + '\')">' +
          '<div class="ev-cal-num">' + (+k.slice(8, 10)) + '</div>' +
          (holi ? '<div class="ev-cal-holi" title="' + C.esc(holi) + '">' + C.esc(holi) + '</div>' : '') +
          '</div>';
      }).join('');
      var wb = E.calWeekBars(wk, list, ym);
      var lanesHtml = wb.bars.map(function (b) {
        var ev = b.ev, t = E.typeOf(ev), past = E.isPast(ev, today);
        var cls = 'ev-cal-bar' + (past ? ' past' : '') + (b.contL ? ' cont-l' : '') + (b.contR ? ' cont-r' : '');
        var style = 'grid-column:' + b.colStart + ' / span ' + b.colSpan + ';grid-row:' + (b.lane + 1) + ';background:' + C.esc(t.bg) + ';border-left-color:' + C.esc(t.color) + ';color:' + C.esc(t.color);
        return '<button type="button" class="' + cls + '" data-date="' + b.startK + '" data-eid="' + C.esc(ev.id) + '" data-start="' + b.startK + '" data-end="' + b.endK + '" data-colstart="' + b.colStart + '" data-colspan="' + b.colSpan + '" data-lane="' + b.lane + '" style="' + style + '" title="' + C.esc(t.name + ' · ' + E.displayTitle(ev) + ' · ' + ev.start + (E.endsOn(ev) !== ev.start ? ' ~ ' + E.endsOn(ev) : '')) + '" onclick="event.stopPropagation();TG.events.openDay(\'' + b.startK + '\',\'' + E.jsq(ev.id) + '\')">' +
          C.esc(E.displayTitle(ev)) + '</button>';
      }).join('');
      return '<div class="ev-cal-week' + (wkHoli ? ' has-holi' : '') + '" data-week="' + wi + '">' +
        '<div class="ev-cal-days">' + daysHtml + '</div>' +
        (wb.bars.length ? '<div class="ev-cal-lanes" style="grid-template-rows:repeat(' + wb.laneCount + ',auto)">' + lanesHtml + '</div>' : '') +
        '</div>';
    }).join('');
    return '<div class="card ev-cal" id="evCal">' +
      '<div class="ev-cal-head">' +
      '<button type="button" class="btn ghost small ev-cal-nav" id="evCalPrev" aria-label="이전 달" onclick="TG.events.moveCal(-1)">◀</button>' +
      '<div class="ev-cal-mid"><b class="ev-cal-label" id="evCalLabel">' + y + '년 ' + m + '월</b>' +
      '<button type="button" class="btn ghost small ev-cal-today" id="evCalToday" onclick="TG.events.goToday()">오늘</button></div>' +
      '<button type="button" class="btn ghost small ev-cal-nav" id="evCalNext" aria-label="다음 달" onclick="TG.events.moveCal(1)">▶</button>' +
      '</div>' +
      '<div class="ev-cal-dows" id="evCalDows">' + dowHead + '</div>' +
      '<div class="ev-cal-grid' + slide + '" id="evCalGrid">' + weeksHtml + '</div>' +
      '<div class="foot-note">날짜 칸을 누르면 그날 일정을 보고, 빈 칸을 누르면 그 날짜로 일정을 추가합니다. 좌우로 밀면 달이 넘어갑니다.</div>' +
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

  /* ---------------- 교제록 연동 ----------------
     연결은 양방향 중 한쪽만 있어도 인정한다: 교제록.eventId → 일정, 또는 일정.fellowshipId → 교제록 */
  E.linkedFellowship = function (evOrId) {
    var ev = (evOrId && typeof evOrId === 'object') ? evOrId : (C.data.together_events || {})[evOrId];
    var eid = (evOrId && typeof evOrId === 'object') ? evOrId.id : evOrId;
    var list = C.data.together_fellowship || {};
    function valid(f) { return !!f && typeof f === 'object' && !Array.isArray(f) && ['dept', 'officer', 'visit'].indexOf(f.type) >= 0; }
    if (ev && ev.fellowshipId && valid(list[ev.fellowshipId])) return Object.assign({ id: ev.fellowshipId }, list[ev.fellowshipId]);
    if (!eid) return null;
    var best = null;
    for (var k in list) {
      if (!Object.prototype.hasOwnProperty.call(list, k)) continue;
      var f = list[k];
      if (!valid(f) || f.eventId !== eid) continue;
      if (!best || (f.createdAt || 0) > (best.createdAt || 0)) best = Object.assign({ id: k }, f);
    }
    return best;
  };
  /* 아직 일정과 연결되지 않은 등록 교제록 (최근 날짜순) */
  E.unlinkedFellowships = function () {
    var list = C.data.together_fellowship || {}, out = [];
    for (var k in list) {
      if (!Object.prototype.hasOwnProperty.call(list, k)) continue;
      var f = list[k];
      if (!f || typeof f !== 'object' || Array.isArray(f) || ['dept', 'officer', 'visit'].indexOf(f.type) < 0) continue;
      var obj = Object.assign({ id: k }, f);
      var linked = (C.fellowship && C.fellowship.linkedEvent) ? C.fellowship.linkedEvent(obj) : null;
      if (linked || f.eventId) continue;
      out.push(obj);
    }
    out.sort(function (a, b) { return (b.date || '').localeCompare(a.date || '') || (b.createdAt || 0) - (a.createdAt || 0); });
    return out;
  };
  E.fellowshipLabel = function (f) {
    var labels = { dept: '부서 교제록', officer: '임원 교제록', visit: '심방 교제록' };
    var tt = (C.fellowship && C.fellowship.recordDisplayTitle) ? C.fellowship.recordDisplayTitle(f) : (f.title || '(제목 없음)');
    return (f.date || '') + ' · ' + (labels[f.type] || '교제록') + ' · ' + tt;
  };
  /* 카드 상세 버튼: 연결 있으면 누구나 바로 보기(열람 전용 포함), 없으면 임원 이상만 등록/교제록 선택.
     fromDay=true면 달력 날짜 팝업용 — 누르면 팝업을 먼저 닫고 이동/등록/선택한다 */
  E.fellowshipBtnHtml = function (ev, can, fromDay, compact) {
    var linked = E.linkedFellowship(ev);
    if (!linked && !can) return '';
    var openFn = fromDay ? 'openFellowshipFromDay' : 'openFellowship';
    var pickFn = fromDay ? 'pickFellowshipFromDay' : 'pickFellowship';
    var idSuffix = (fromDay ? 'Day_' : '_') + C.esc(ev.id);
    /* 1225-80: 일정카드 하단 한 줄 컴팩트 라벨(compact=true) — 날짜 팝업·기본 호출은 기존 라벨 유지 */
    var openLabel = compact ? (linked ? '📝 교제록' : '📖 교제록') : (linked ? '📝 교제록 열기' : '📖 교제록 등록');
    var pickLabel = compact ? '🔗 선택' : '📖 교제록 선택';
    var btn = '<button type="button" class="mini-btn" id="evFellowshipBtn' + idSuffix + '" onclick="TG.events.' + openFn + '(\'' + E.jsq(ev.id) + '\')">' +
      openLabel + '</button>';
    if (!linked) btn += '<button type="button" class="mini-btn" id="evFellowshipPick' + idSuffix + '" onclick="TG.events.' + pickFn + '(\'' + E.jsq(ev.id) + '\')">' + pickLabel + '</button>';
    return btn;
  };
  /* 일정 상세(달력 팝업 포함)에서 등록된 교제록을 골라 연결 — 종류별 칩 + 검색으로 좁혀 본다 */
  E.pickFellowship = function (id) {
    if (!C.auth.isOfficer()) { C.toast('교제록 연결은 임원 이상만 할 수 있습니다.', 'info'); return; }
    var ev = (C.data.together_events || {})[id];
    if (!ev) { C.toast('일정을 찾을 수 없습니다.', 'error'); return; }
    if (E.linkedFellowship(Object.assign({ id: id }, ev))) { C.toast('이미 교제록과 연결되어 있습니다.', 'info'); return; }
    var list = E.unlinkedFellowships();
    E._pickType = 'all'; E._pickQ = '';
    var kindLabels = { dept: '부서 교제록', officer: '임원 교제록', visit: '심방 교제록' };
    var counts = {};
    list.forEach(function (f) { counts[f.type] = (counts[f.type] || 0) + 1; });
    var chips = list.length ? '<div class="chip-row link-pick-chips" id="evPickChips">' +
      '<button type="button" class="chip active" data-type="all" onclick="TG.events.setPickType(\'all\')">전체 ' + list.length + '</button>' +
      ['dept', 'officer', 'visit'].filter(function (k) { return counts[k]; }).map(function (k) {
        return '<button type="button" class="chip" data-type="' + k + '" onclick="TG.events.setPickType(\'' + k + '\')">' + kindLabels[k] + ' ' + counts[k] + '</button>';
      }).join('') + '</div>' : '';
    var rows = list.length ? list.map(function (f) {
      return '<button type="button" class="btn ghost link-pick-item" data-type="' + C.esc(f.type) + '" data-search="' + C.esc((E.fellowshipLabel(f) + ' ' + (f.place || '')).toLowerCase()) + '" onclick="TG.events.linkFellowship(\'' + E.jsq(id) + '\',\'' + E.jsq(f.id) + '\')">' + C.esc(E.fellowshipLabel(f)) + '</button>';
    }).join('') + '<div class="empty" id="evPickEmpty" style="display:none">이 종류·검색에 맞는 교제록이 없습니다.</div>'
      : '<div class="empty">연결할 수 있는 등록 교제록이 없습니다.</div>';
    C.modal('📖 교제록 선택', '<input class="input" type="search" placeholder="🔍 교제록 제목·날짜 검색" oninput="TG.events.filterPick(this.value)">' + chips +
      '<div class="link-pick-list" id="evPickList">' + rows + '</div>', { wide: true });
  };
  E.setPickType = function (type) {
    E._pickType = type || 'all';
    var chips = C.$('evPickChips');
    if (chips) {
      var btns = chips.querySelectorAll('.chip');
      for (var i = 0; i < btns.length; i++) btns[i].classList.toggle('active', btns[i].getAttribute('data-type') === E._pickType);
    }
    E.filterPick(E._pickQ || '');
  };
  E.filterPick = function (q) {
    q = String(q || '').trim().toLowerCase();
    E._pickQ = q;
    var box = C.$('evPickList'); if (!box) return;
    var type = E._pickType || 'all', shown = 0;
    var items = box.querySelectorAll('.link-pick-item');
    for (var i = 0; i < items.length; i++) {
      var ok = (type === 'all' || items[i].getAttribute('data-type') === type) &&
        (!q || (items[i].getAttribute('data-search') || '').indexOf(q) >= 0);
      items[i].style.display = ok ? '' : 'none';
      if (ok) shown++;
    }
    var empty = C.$('evPickEmpty');
    if (empty) empty.style.display = shown ? 'none' : '';
  };
  E.linkFellowship = async function (eid, fid) {
    try {
      if (!C.auth.isOfficer()) { C.toast('교제록 연결은 임원 이상만 할 수 있습니다.', 'info'); return; }
      var ev = (C.data.together_events || {})[eid], f = (C.data.together_fellowship || {})[fid];
      if (!ev || !f) throw new Error('연결할 기록을 찾을 수 없습니다.');
      if (E.linkedFellowship(Object.assign({ id: eid }, ev))) throw new Error('이미 교제록과 연결되어 있습니다.');
      var other = (C.fellowship && C.fellowship.linkedEvent) ? C.fellowship.linkedEvent(Object.assign({ id: fid }, f)) : null;
      if (other || f.eventId) throw new Error('이미 다른 일정과 연결된 교제록입니다.');
      /* 1225-61: 연결 필드는 평탄 multi-path PATCH 만 */
      var evLinkPatch = {}; evLinkPatch[eid + '/fellowshipId'] = fid;
      await C.db.patch(E.PATH, evLinkPatch);
      try { var fLinkPatch = {}; fLinkPatch[fid + '/eventId'] = eid; await C.db.patch('together_fellowship', fLinkPatch); } catch (err) {}
      E.open[eid] = true;
      C.closeModal();
      C.toast('교제록과 연결되었습니다.', 'success');
      E.refresh();
    } catch (err) { if (!err.code) C.toast(err.message || '오류', 'error'); }
  };
  E.openFellowship = function (id) {
    var ev = (C.data.together_events || {})[id];
    if (!ev) { C.toast('일정을 찾을 수 없습니다.', 'error'); return; }
    var linked = E.linkedFellowship(Object.assign({ id: id }, ev));
    if (linked) {
      if (C.fellowship && C.fellowship.goToCard) C.fellowship.goToCard(linked.id);
      else if (C.fellowship && C.fellowship.setType) C.fellowship.setType(linked.type);
      return;
    }
    if (!C.auth.isOfficer()) { C.toast('교제록 등록은 임원 이상만 할 수 있습니다.', 'info'); return; }
    if (!C.fellowship || !C.fellowship.openForm) { C.toast('교제록 모듈을 불러오지 못했습니다.', 'error'); return; }
    /* 1225-58(추가): 일정에서 교제록을 새로 열면 분류 종류로 열고, 본문 기본값 = 일정 제목+교제내용 */
    var evObj = Object.assign({ id: id }, ev);
    var cls = (C.fellowship.classifyEvent) ? C.fellowship.classifyEvent(evObj) : null;
    var ft = cls ? cls.type : 'dept';
    var autoBody = (C.fellowship.autoBodyForEvent) ? C.fellowship.autoBodyForEvent(evObj, ft) : (ev.note || '');
    var dispTitle = (C.fellowship.eventPrefixTitle) ? C.fellowship.eventPrefixTitle(evObj) : (ev.title || '');
    C.fellowship.openForm(ft, null, { title: dispTitle, date: ev.start || '', place: ev.place || '', body: autoBody, eventId: id, officerType: cls && cls.officerType || '', fellowshipNote: ev.fellowshipNote || '' });
  };
  /* 달력 날짜 팝업에서 바로 교제록으로 — 팝업이 교제록 화면/폼을 가리지 않게 먼저 닫는다 */
  E.openFellowshipFromDay = function (id) { E.closeDay(); E.openFellowship(id); };
  /* 달력 날짜 팝업에서 바로 수정·복사·삭제 — 팝업을 먼저 닫고 목록 카드와 같은 동작을 연다 */
  E.editFromDay = function (id) { E.closeDay(); E.openForm(id); };
  E.copyFromDay = function (id) { E.closeDay(); E.openForm(null, id); };
  E.deleteFromDay = function (id) { E.closeDay(); E.confirmDelete(id); };
  E.pickFellowshipFromDay = function (id) { E.closeDay(); E.pickFellowship(id); };

  /* ---------------- 1225-79: 구역모임 일정카드 — 소속 부서원 명단 · 공유 링크 ---------------- */
  /* 1225-81: 공유 링크는 C.link(공유·딥링크 공통 규칙) 한 곳에서만 만든다 — 쿼리·해시 보존·인앱 직행과 같은 규칙 */
  E.SHARE_BASE = C.link.BASE;
  E.districtBoxHtml = function (ev) {
    var d = E.detectDistrict(ev);
    if (!d) return '';
    var mem = E.membersOfDistrict(d);
    var idAttr = C.esc(ev.id);
    var chips = mem.length ? '<div class="ev-district-names" id="evDistrictNames_' + idAttr + '">' + mem.map(function (m) {
      var cls = (C.attendance && C.attendance.nameCls) ? C.attendance.nameCls(m) : '';
      return '<button type="button" class="ev-district-chip' + cls + '" data-mid="' + C.esc(m.id) + '" onclick="TG.attendance.openMemberInfo(\'' + E.jsq(m.id) + '\')">' + C.esc(m.name || '') + '</button>';
    }).join('') + '</div>' : '<div class="ev-district-empty">우리 동행부 부서원이 없는 구역입니다.</div>';
    return '<div class="ev-district-box" id="evDistrictBox_' + idAttr + '" data-district="' + C.esc(d) + '">' +
      '<div class="ev-district-head"><span class="ev-district-tag">🏘️ ' + C.esc(d) + ' 구역모임</span>' +
      '<span class="ev-district-count">동행부 <b>' + mem.length + '명</b></span>' +
      '<span class="ev-district-hint">이름을 누르면 부서원 정보</span></div>' + chips + '</div>';
  };
  E.shareUrl = function (id) { return C.link.event(id); };
  E.shareSummary = function (ev) {
    var lines = ['[동행부] ' + E.displayTitle(ev)];
    var s = ev.start || '', en = E.endsOn(ev);
    if (C.isYmd(s)) lines.push('📅 ' + C.fmtDay(s) + (en && en !== s ? ' ~ ' + C.fmtDay(en) : '') + (ev.time ? ' ' + ev.time : ''));
    if (ev.place) lines.push('📍 ' + ev.place);
    var d = E.detectDistrict(ev);
    if (d) {
      var mem = E.membersOfDistrict(d);
      lines.push('🏘️ ' + d + ' 동행부' + (mem.length ? ' (' + mem.length + '명): ' + mem.map(function (m) { return m.name; }).join('·') : ''));
    }
    var note = String(ev.note || '').trim();
    if (note) lines.push('📝 ' + note.slice(0, 200));
    return lines.join('\n');
  };
  E.shareText = function (ev) { return E.shareSummary(ev) + '\n🔗 ' + E.shareUrl(ev.id); };
  E.sharePayload = function (ev) { return { title: E.displayTitle(ev), text: E.shareSummary(ev), url: E.shareUrl(ev.id), full: E.shareText(ev) }; };
  E._lastShare = null;
  /* 공유: navigator.share 지원 시 시스템 공유 시트(안드로이드 카톡 등) → 취소/미지원/실패 시 클립보드 복사 + 토스트 */
  E.shareEvent = async function (id) {
    var raw = (C.data.together_events || {})[id];
    if (!raw || typeof raw !== 'object') { C.toast('일정을 찾을 수 없습니다.', 'error'); return { ok: false, method: 'missing' }; }
    var ev = Object.assign({ id: id }, raw);
    var payload = E.sharePayload(ev);
    var res = { ok: true, method: 'clipboard', url: payload.url, text: payload.full, title: payload.title, summary: payload.text };
    try {
      if (typeof navigator !== 'undefined' && navigator.share) {
        try {
          await navigator.share({ title: payload.title, text: payload.text, url: payload.url });
          res.method = 'share';
          E._lastShare = res;
          return res;
        } catch (err) {
          if (err && err.name === 'AbortError') { res.ok = false; res.method = 'cancel'; E._lastShare = res; return res; }
        }
      }
      var copied = false;
      try {
        if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.writeText) {
          await navigator.clipboard.writeText(payload.full); copied = true;
        }
      } catch (e1) { copied = false; }
      if (!copied && C.attendance && C.attendance.copyPhoneFallback) copied = C.attendance.copyPhoneFallback(payload.full);
      res.method = copied ? 'clipboard' : 'fail';
      res.ok = !!copied;
      E._lastShare = res;
      C.toast(copied ? '일정카드 링크를 복사했어요. 카톡에 붙여넣어 보내 보세요.' : '공유 링크를 복사하지 못했습니다.', copied ? 'success' : 'error');
      return res;
    } catch (e) {
      res.ok = false; res.method = 'fail'; E._lastShare = res;
      C.toast('공유하지 못했습니다.', 'error');
      return res;
    }
  };
  /* 1225-79: 부서원 정보 창 등 다른 화면에서 특정 일정 카드로 바로 이동(교제록 › 일정 탭 전환 후 카드 펼침·강조) */
  E.openCardFromAnywhere = function (id) {
    var raw = (C.data.together_events || {})[id];
    if (!raw || typeof raw !== 'object' || typeof raw.title !== 'string') { C.toast('일정을 찾을 수 없습니다.', 'error'); return false; }
    if (E.isHiddenEvent(Object.assign({ id: id }, raw))) { C.toast('우리 부서원이 속하지 않은 구역의 구역모임이라 표시하지 않습니다.', 'info'); return false; }
    C.ui.tab = 'fellowship'; C.ui.fellowshipType = 'events';
    if (C.saveRoute) C.saveRoute();
    if (C.app && C.app.go) C.app.go('fellowship');
    return E.goToCard(id);
  };

  E.cardHtml = function (ev, today, can) {
    var t = E.typeOf(ev);
    var todayS = today || C.today();
    /* 1223-19: 반복 일정은 다음 회차를 대표로 날짜·D-day 표시 */
    var dv = E.cardEvent(ev, todayS);
    var past = E.isPast(dv, todayS);
    var badge = E.statusBadge(dv, todayS);
    var rep = E.repeatOf(ev), repUntil = E.repeatUntilOf(ev);
    var repBadge = rep !== 'none' ? '<span class="ev-badge repeat">🔁 ' + C.esc(E.repeatLabel(rep)) + '</span>' : '';
    var en = E.endsOn(dv);
    var dateTxt = C.fmtShort(dv.start) + (en && en !== dv.start ? ' ~ ' + C.fmtShort(en) + ' (' + (C.diffDays(dv.start, en) + 1) + '일간)' : '');
    var open = !!E.open[ev.id];
    var idAttr = C.esc(ev.id), jsId = E.jsq(ev.id);
    var chk = E.checklistOf(ev);
    /* 1225-52: 접힌 카드 요약에 체크리스트 바로 표시(펼치면 CSS로 숨김 — 상세의 체크리스트만) */
    var chkDone = chk.filter(function (x) { return x.done; }).length;
    var sumChk = chk.length
      ? '<span class="ev-card-sum-chk">' +
          '<span class="ev-card-sum-chk-head">✅ 준비 체크리스트 ' + chkDone + '/' + chk.length + '</span>' +
          chk.map(function (x) { return '<span class="ev-card-sum-chk-item' + (x.done ? ' done' : '') + '">' + (x.done ? '☑' : '☐') + ' ' + C.esc(x.text) + '</span>'; }).join('') +
        '</span>'
      : '';
    var fBtn = E.fellowshipBtnHtml(ev, can, false, true);
    var shareBtn = '<button type="button" class="mini-btn ev-share-btn" id="evShare_' + idAttr + '" onclick="TG.events.shareEvent(\'' + jsId + '\')">📤 공유</button>';
    var acts = (fBtn || can || shareBtn)
      ? '<span class="entry-acts ev-card-acts">' + shareBtn + fBtn +
        (can
          ? '<button type="button" class="mini-btn" id="evEdit_' + idAttr + '" data-eg-ref="event:' + idAttr + '" data-eg-label="수정하기" onclick="TG.events.openForm(\'' + jsId + '\')">✏️ 수정</button>' +
            '<button type="button" class="mini-btn" id="evCopy_' + idAttr + '" onclick="TG.events.openForm(null,\'' + jsId + '\')">📄 복사</button>' +
            '<button type="button" class="mini-btn danger ev-del-btn" id="evDel_' + idAttr + '" aria-label="일정 삭제" title="삭제" onclick="TG.events.confirmDelete(\'' + jsId + '\')">🗑</button>'
          : '') +
        '</span>'
      : '';
    return '<div class="card ev-card ' + (open ? 'open' : 'collapsed') + (past ? ' is-past' : '') + '" id="ev-card-' + idAttr + '" data-id="' + idAttr + '" data-eid="' + idAttr + '" data-type="' + C.esc(t.id) + '" style="border-left-color:' + C.esc(past ? '#94a3b8' : t.color) + '">' +
      '<button type="button" class="ev-card-sum" aria-expanded="' + (open ? 'true' : 'false') + '" onclick="TG.events.toggleCard(this)">' +
      '<span class="ev-card-sum-main">' +
      '<span class="ev-card-sumline">' +
      '<span class="ev-type-badge" style="background:' + C.esc(t.bg) + ';color:' + C.esc(t.color) + '"><i class="ev-dot" style="background:' + C.esc(t.color) + '"></i>' + C.esc(t.name) + '</span>' +
      (E.detectDistrict(ev) ? '<span class="ev-district-badge">🏘️ ' + C.esc(E.detectDistrict(ev)) + '</span>' : '') +
      (badge ? '<span class="ev-badge ' + badge.cls + '">' + C.esc(badge.text) + '</span>' : '') +
      repBadge +
      '<span class="ev-card-date">📅 ' + dateTxt + '</span>' +
      (ev.time ? '<span class="ev-card-time">⏰ ' + C.esc(ev.time) + '</span>' : '<span class="ev-card-time ev-all-day">종일</span>') +
      '</span>' +
      '<span class="ev-card-title">' + C.esc(E.displayTitle(ev)) + '</span>' +
      sumChk +
      '</span>' +
      '<span class="ev-card-chev" aria-hidden="true">' + (open ? '▴' : '▾') + '</span>' +
      '</button>' +
      '<div class="ev-card-detail"' + (open ? '' : ' hidden') + '>' +
      E.districtBoxHtml(ev) +
      (rep !== 'none' ? '<div class="ev-card-meta ev-rep-meta">🔁 ' + C.esc(E.repeatLabel(rep)) + (repUntil ? ' · ' + C.esc(repUntil) + '까지' : ' · 종료일 없음(1년 전개)') + '</div>' : '') +
      (ev.place ? '<div class="ev-card-meta">📍 ' + C.esc(ev.place) + '</div>' : '') +
      (ev.note ? '<div class="ev-card-note">' + C.esc(ev.note) + '</div>' : '') +
      E._chkHtml(ev, can) +
      '<div class="ev-card-foot-row ev-card-foot-row-line"><span class="ev-card-foot">' + C.esc(ev.author || '') +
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
      return '<div class="empty">' + ((E.state.q || (E.state.typeIds && E.state.typeIds.length)) ? '검색·종류 조건에 맞는 일정이 없습니다.' : '아직 일정이 없습니다. 첫 일정을 추가해 보세요.') + '</div>';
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
    var cw = C.$('evCalWrap');
    var anim = E._calAnim || ''; E._calAnim = '';
    if (cw) cw.innerHTML = E.state.cal ? E.calHtml(anim) : '';
    var l = C.$('evList'); if (l) { l.innerHTML = E.listHtml(); if (C.editGuard) { try { C.editGuard.scan(l); } catch (e0) {} } }
    var cb = C.$('evCalBtn');
    if (cb) { cb.classList.toggle('primary', !!E.state.cal); cb.classList.toggle('ghost', !E.state.cal); cb.setAttribute('aria-pressed', E.state.cal ? 'true' : 'false'); }
  };
  E.refresh = function () {
    if (C.ui && C.ui.tab === 'fellowship' && C.ui.fellowshipType === 'events') {
      if (C.fellowship && C.fellowship.render) C.fellowship.render(C.$('app'));
    } else if (C.app && C.app.render) C.app.render();
  };
  E.setQuery = function (v) { E.state.q = String(v == null ? '' : v); if (C.saveRoute) C.saveRoute(); E.refreshList(); };
  E.setTypeFilter = function (id) {
    var v = String(id == null ? 'all' : id);
    if (v !== 'all' && v !== '' && !E.typeById(v)) v = 'all';
    E.state.typeIds = v === 'all' ? [] : [v];
    E.state.typeId = v;
    if (C.saveRoute) C.saveRoute();
    E.refreshList();
  };
  /* 분류 범례 토글: 하나 누르면 그것만, 더 누르면 추가(중복 선택), 다시 누르면 해제, 다 풀면 전체 */
  E.toggleTypeFilter = function (id) {
    var v = String(id == null ? 'all' : id);
    if (v === 'all') { E.setTypeFilter('all'); return; }
    if (v !== '' && !E.typeById(v)) return;
    var sel = (E.state.typeIds || []).slice();
    var i = sel.indexOf(v);
    if (i >= 0) sel.splice(i, 1); else sel.push(v);
    E.state.typeIds = sel;
    E.state.typeId = sel.length === 1 ? sel[0] : 'all';
    if (C.saveRoute) C.saveRoute();
    E.refreshList();
  };
  /* 1223-22: 일정 화면 상태 — 달력/목록 보기·달력 연월·종류 필터·검색어 */
  E.viewState = function () {
    return {
      view: E.state.cal ? 'cal' : 'list',
      calYm: /^\d{4}-(0[1-9]|1[0-2])$/.test(String(E.state.ym || '')) ? String(E.state.ym) : '',
      typeFilter: (E.state.typeIds && E.state.typeIds.length) ? E.state.typeIds.join(',') : 'all',
      q: String(E.state.q || '')
    };
  };
  /* 1225-86: 저장된 보기가 'list'(사용자가 직접 접음)일 때만 접힘, 'cal'·알 수 없는 값은 기본값(펼침) */
  E.restoreViewState = function (s) {
    if (!s || typeof s !== 'object') return false;
    E.state.cal = s.view !== 'list';
    E.state.ym = /^\d{4}-(0[1-9]|1[0-2])$/.test(String(s.calYm || '')) ? String(s.calYm) : '';
    E.state.typeIds = (typeof s.typeFilter === 'string' && s.typeFilter && s.typeFilter !== 'all')
      ? s.typeFilter.split(',').filter(function (id) { return id === '' || !!E.typeById(id); }) : [];
    E.state.typeId = E.state.typeIds.length === 1 ? E.state.typeIds[0] : 'all';
    E.state.q = typeof s.q === 'string' ? s.q.slice(0, 120) : '';
    return true;
  };

  /* 1225-86: 일정 화면 상태를 기본값(달력 펼침)으로 되돌림 — 콜드 스타트·로그아웃 초기화 경로에서 사용 */
  E.resetViewDefaults = function () {
    E.state = { q: '', typeId: 'all', typeIds: [], cal: true, ym: '' };
    E._calAnim = '';
  };

  /* ---------------- 날짜 팝업 (#evDaySheet) ---------------- */
  E._dayList = function (day, focusId) {
    /* 1223-19: 반복 일정은 그날에 해당하는 회차를 가상 인스턴스로 펼쳐 표시 */
    var list = E.eventsOnDay(day, E.expand(E.filtered(), { rangeStart: day, rangeEnd: day }));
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
    var can = C.auth.isOfficer();
    var blocks = list.map(function (ev) {
      var t = E.typeOf(ev);
      var badge = E.statusBadge(ev, today);
      var en = E.endsOn(ev);
      var rep = E.repeatOf(ev);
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
        (rep !== 'none' ? '<span class="ev-badge repeat">🔁 ' + C.esc(E.repeatLabel(rep)) + '</span>' : '') +
        '<button type="button" class="btn small ghost ev-day-go" aria-label="일정 카드로 이동" onclick="TG.events.goToCard(\'' + E.jsq(ev.id) + '\')">카드로 이동 ↓</button>' +
        '</div>' +
        '<div class="ev-day-title">' + C.esc(E.displayTitle(ev)) + '</div>' +
        E.districtBoxHtml(ev) +
        '<div class="ev-day-line">' + spanTxt + '</div>' +
        (ev.time ? '<div class="ev-day-line">⏰ ' + C.esc(ev.time) + '</div>' : '<div class="ev-day-line ev-all-day">🕐 종일</div>') +
        (ev.place ? '<div class="ev-day-line">📍 ' + C.esc(ev.place) + '</div>' : '') +
        (ev.note ? '<div class="ev-day-note">' + C.esc(ev.note) + '</div>' : '') +
        chkHtml +
        (function () {
          var fb = E.fellowshipBtnHtml(ev, can, true);
          var share = '<button type="button" class="mini-btn ev-share-btn" id="evShareDay_' + C.esc(ev.id) + '" onclick="TG.events.shareEvent(\'' + E.jsq(ev.id) + '\')">📤 공유</button>';
          var acts = share + fb + (can
            ? '<button type="button" class="mini-btn" id="evEditDay_' + C.esc(ev.id) + '" data-eg-ref="event:' + C.esc(ev.id) + '" data-eg-label="수정하기" onclick="TG.events.editFromDay(\'' + E.jsq(ev.id) + '\')">수정하기</button>' +
              '<button type="button" class="mini-btn" id="evCopyDay_' + C.esc(ev.id) + '" onclick="TG.events.copyFromDay(\'' + E.jsq(ev.id) + '\')">📄 복사</button>' +
              '<button type="button" class="mini-btn danger" id="evDelDay_' + C.esc(ev.id) + '" onclick="TG.events.deleteFromDay(\'' + E.jsq(ev.id) + '\')">🗑 삭제</button>'
            : '');
          return acts ? '<div class="ev-card-foot-row"><span class="entry-acts ev-card-acts">' + acts + '</span></div>' : '';
        })() +
        '</div>';
    }).join('');
    return '<div class="sheet-bg ev-day-bg modal-enter" id="evDaySheet" onclick="if(event.target===this)TG.events.closeDay()">' +
      '<div class="sheet-box ev-day-box modal-enter" role="dialog" aria-modal="true" aria-label="날짜별 일정">' +
      '<div class="sheet-head"><div class="sheet-title" id="evDayTitle">📅 ' + C.fmtDay(day) + ' 일정' + (list.length > 1 ? ' <span class="ev-day-count">' + list.length + '건</span>' : '') + '</div>' +
      '<button type="button" class="icon-btn sheet-close" id="evDayCloseBtn" aria-label="닫기" onclick="TG.events.closeDay()">✕</button></div>' +
      (E.holidayOf(day) ? '<div class="ev-day-holi-row"><span class="ev-holi-badge" id="evDayHoliday">🎉 ' + C.esc(E.holidayOf(day)) + '</span></div>' : '') +
      '<div class="sheet-body" id="evDayBody">' + blocks + '</div>' +
      (can ? '<div class="ev-day-foot"><button type="button" class="btn primary ev-day-add" id="evDayAdd" onclick="TG.events.addFromDay()">＋ 이 날 일정 추가</button></div>' : '') +
      '</div></div>';
  };
  /* 1223-19: 날짜 팝업의 '＋ 이 날 일정 추가' — 팝업 닫고 그 날짜로 추가 폼을 연다 */
  E.addFromDay = function () {
    var d = E.day && E.day.day;
    if (!C.isYmd(d)) return;
    E.closeDay();
    E.openForm(null, { start: d, end: d });
  };
  E.openDay = function (day, focusId) {
    if (!C.isYmd(day)) return;
    var list = E._dayList(day, focusId);
    if (!list.length) {
      /* 1223-19: 임원 이상은 빈 날짜 칸 탭 → 그 날짜로 일정 추가 폼 바로 열기 (부서원은 열람 전용 그대로) */
      if (C.auth.isOfficer()) { E.closeDay(); E.openForm(null, { start: day, end: day }); }
      return;
    }
    var wasOpen = !!E.day && !!C.$('evDaySheet');
    E.day = { day: day, focusId: focusId || '' };
    var root = C.$('evDayRoot');
    if (!root) { root = document.createElement('div'); root.id = 'evDayRoot'; (document.body || document.documentElement).appendChild(root); }
    root.innerHTML = E.daySheetHtml();
    if (C.editGuard) { try { C.editGuard.scan(root); } catch (e0) {} }
    try { document.body.classList.add('sheet-open'); } catch (e) {}
    if (C.saveOpenSheet) C.saveOpenSheet({ kind: 'evDay', day: day, focusId: focusId || '' });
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
    if (C.saveOpenSheet) C.saveOpenSheet(null);
  };
  E.goToCard = function (id) {
    var exists = E.all().some(function (ev) { return ev.id === id; });
    if (!exists) { E.closeDay(); return false; }
    var rawCard = (C.data.together_events || {})[id];
    if (rawCard && E.isHiddenEvent(Object.assign({ id: id }, rawCard))) {
      E.closeDay();
      C.toast('우리 부서원이 속하지 않은 구역의 구역모임이라 표시하지 않습니다.', 'info');
      return false;
    }
    E.closeDay();
    E.open[id] = true;
    var visible = E.filtered().some(function (ev) { return ev.id === id; });
    if (!visible) {
      E.state.q = '';
      E.state.typeIds = [];
      E.state.typeId = 'all';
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
  /* 일정 폼의 교제록 연결: 등록된 교제록 선택 또는 (새 등록일 때) 교제록도 함께 등록 */
  E.alsoFellowshipHtml = function (showAlso) {
    var labels = { dept: '부서 교제록', officer: '임원 교제록', visit: '심방 교제록' };
    /* 등록된 교제록은 종류별로 묶어 보여준다 */
    var unlinkedF = E.unlinkedFellowships();
    var fOpts = '<option value="">연결 안 함</option>' + ['dept', 'officer', 'visit'].map(function (k) {
      var inGroup = unlinkedF.filter(function (f) { return f.type === k; });
      if (!inGroup.length) return '';
      return '<optgroup label="' + labels[k] + '">' + inGroup.map(function (f) {
        return '<option value="' + C.esc(f.id) + '">' + C.esc(E.fellowshipLabel(f)) + '</option>';
      }).join('') + '</optgroup>';
    }).join('');
    return '<label class="cfg-lab">📖 등록된 교제록 선택<select class="input" id="evExistingFellowship" onchange="TG.events.pickExistingFellowship(this.value)">' + fOpts + '</select></label>' +
      (showAlso ? '<div class="form-grid">' +
        '<label class="keep-line"><input type="checkbox" id="evAlsoFellowship" onchange="TG.events.toggleAlsoFellowship(this.checked)"> 교제록도 함께 등록</label>' +
        '<label class="cfg-lab">교제록 종류<select class="input" id="evFellowshipType" disabled>' +
        ['dept', 'officer', 'visit'].map(function (k) { return '<option value="' + k + '">' + labels[k] + '</option>'; }).join('') +
        '</select></label></div>' +
        '<div class="foot-note ev-auto-note">📌 머리말(부서교제·임원교제·부서심방)을 고르면 해당 교제록에 자동으로 등록·연결됩니다(일정 종류와 상관없이). 위에서 종류를 직접 고르면 그 종류로 함께 등록됩니다.</div>' : '');
  };
  E.pickExistingFellowship = function (v) {
    var box = C.$('evAlsoFellowship'), s = C.$('evFellowshipType');
    if (v && box) box.checked = false;
    if (s) s.disabled = !!v || !(box && box.checked);
  };
  E.toggleAlsoFellowship = function (on) {
    var picked = C.val('evExistingFellowship');
    if (picked && on) { var box = C.$('evAlsoFellowship'); if (box) box.checked = false; on = false; }
    var s = C.$('evFellowshipType'); if (s) s.disabled = !on;
  };

  /* 1225-60: 일정 머리말 칩(세그먼트) — 없음 | 부서교제 | 임원교제 | 부서심방
     · 머리말을 고르고 #evTitle 에 추가글을 적으면 저장 제목은 '<머리말> (<추가글>)' 괄호 형식(추가글이 비면 머리말만)
     · fellowshipKind('' | 'dept' | 'officer' | 'visit') 도 함께 저장 — F.classifyEvent 가 태그와 무관하게 최우선 분류 */
  E.PREFIXES = [
    { kind: '', label: '없음' },
    { kind: 'dept', label: '부서교제' },
    { kind: 'officer', label: '임원교제' },
    { kind: 'visit', label: '부서심방' }
  ];
  E.prefixWord = function (kind) {
    if (C.fellowship && C.fellowship.eventPrefixWord) return C.fellowship.eventPrefixWord(kind);
    return ({ dept: '부서교제', officer: '임원교제', visit: '부서심방' })[kind] || '';
  };
  E.prefixPlaceholder = function (kind) {
    if (kind === 'visit') return '추가 내용 (예: 김OO 가정) — 비워도 「부서심방」로 저장 · 체크한 부서원은 괄호로 자동 입력';
    return '추가글 (예: 동계준비) — 비워도 「' + E.prefixWord(kind) + '」로 저장';
  };
  /* ---------------- 1225-94: 심방일정 ↔ 부서원 체크 연동 ----------------
     · 머리말 「부서심방」 또는 일정 종류·제목이 심방 계열이면 부서원 체크 영역(#evVisitWrap) 표시
     · 부서원을 체크하면 #evTitle(추가 내용)에 '(이름b, 이름s)' 로 자동 반영 — 기존 글은 보존, 괄호만 갱신(중복 괄호 0)
     · 체크한 부서원 id 는 일정.visitMemberIds 로 저장 → 심방교제록 대상자·부서원 현황(심방 횟수)에 자동 반영 */
  E.TITLE_HINT_DEFAULT = '머리말을 고르고 뒤에 추가글을 적어 주세요';
  E.TITLE_HINT_VISIT = '추가 내용을 적거나 아래에서 심방한 부서원을 체크하세요 (체크한 이름은 괄호에 자동 반영)';
  E.visitRoster = function () {
    if (C.fellowship && C.fellowship.visitRoster) return C.fellowship.visitRoster();
    return [];
  };
  E.isVisitForm = function () {
    if (!E.form) return false;
    if (E.form.prefixKind === 'visit') return true;
    var sel = C.$('evType');
    if (sel) {
      var t = E.typeById(sel.value);
      if (t && /심방/.test(t.name || '')) return true;
    }
    if (E.form.prefixKind === '') {
      var inp = C.$('evTitle');
      if (inp && /심방/.test(String(inp.value || ''))) return true;
      if (E.form.id) {
        var orig = (C.data.together_events || {})[E.form.id];
        if (orig && /심방/.test(String(orig.title || ''))) return true;
      }
    }
    return false;
  };
  E.visitBoxHtml = function () {
    var roster = E.visitRoster();
    var sel = (E.form && Array.isArray(E.form.visitMembers)) ? E.form.visitMembers : [];
    if (!roster.length) return '<div class="muted small">등록된 부서원이 없습니다. 출석부 › 부서원 관리에서 추가해 주세요.</div>';
    var F = C.fellowship;
    return '<div class="people-chips ev-visit-chips">' + roster.map(function (r) {
      var on = sel.indexOf(r.id) >= 0;
      var cls = (F && F.personCls) ? F.personCls(r.name) : '';
      return '<button type="button" class="person-toggle ev-visit-chip' + (on ? ' on' : '') + cls + '" data-vmid="' + C.esc(r.id) + '" aria-pressed="' + (on ? 'true' : 'false') + '" onclick="TG.events.toggleVisitMember(\'' + C.esc(r.id) + '\')">' + (on ? '✓ ' : '') + C.esc(r.name) + '</button>';
    }).join('') + '</div><div class="muted small ev-visit-count">' + sel.length + '명 선택</div>';
  };
  E.renderVisitBox = function () {
    var box = C.$('evVisitBox'); if (box) box.innerHTML = E.visitBoxHtml();
  };
  E.syncVisitWrap = function () {
    if (typeof document === 'undefined') return;
    var wrap = C.$('evVisitWrap'); if (!wrap) return;
    var on = E.isVisitForm();
    var hint = C.$('evTitleHint');
    if (hint) hint.textContent = on ? E.TITLE_HINT_VISIT : E.TITLE_HINT_DEFAULT;
    var was = wrap.style.display !== 'none';
    wrap.style.display = on ? '' : 'none';
    if (!on) return;
    if (!was) E.renderVisitBox();
    else { var cnt = wrap.querySelector('.ev-visit-count'); if (cnt) cnt.textContent = ((E.form && E.form.visitMembers) || []).length + '명 선택'; }
  };
  E.visitCheckedNames = function () {
    var roster = E.visitRoster(), sel = (E.form && Array.isArray(E.form.visitMembers)) ? E.form.visitMembers : [], out = [];
    roster.forEach(function (r) { if (sel.indexOf(r.id) >= 0 && out.indexOf(r.name) < 0) out.push(r.name); });
    return out;
  };
  E.applyVisitMembersToTitle = function () {
    var inp = C.$('evTitle'); if (!inp || !E.form) return;
    var roster = E.visitRoster(), byName = {};
    roster.forEach(function (r) { byName[r.name] = r.id; if (r.plain) byName[r.plain] = r.id; });
    var checked = E.visitCheckedNames();
    var raw = String(inp.value || '');
    /* 1) 끝 괄호 '(…)' 안이 전부 부서원 이름이면 자동 영역 — 걷어내고 새로 붙인다(중복 괄호 방지) */
    var manual = raw;
    var m = /^(.*?)\s*[\(（]([^()（）]*)[\)）]\s*$/.exec(raw);
    if (m) {
      var inner = m[2].split(/\s*[,，、]\s*/).map(function (s) { return s.trim(); }).filter(Boolean);
      if (!inner.length || inner.every(function (t) { return !!byName[t.replace(/^[\(（\s]+|[\)）\s]+$/g, '')]; })) manual = m[1];
    }
    /* 2) 쉼표로 나눈 토큰 중 부서원 이름 토큰은 자동 영역으로 제거 */
    var manualToks = manual.split(/\s*[,，、]\s*/).map(function (s) { return s.trim(); }).filter(function (t) {
      if (!t) return false;
      var clean = t.replace(/^[\(（\s]+|[\)）\s]+$/g, '');
      return !byName[t] && !byName[clean];
    });
    var kind = E.form.prefixKind || '';
    if (kind === 'visit') {
      inp.value = manualToks.concat(checked).join(', ');
    } else {
      var base = manualToks.join(', ');
      inp.value = checked.length ? ((base ? base + ' ' : '') + '(' + checked.join(', ') + ')') : base;
    }
    E.updatePrefixPreview();
  };
  E.toggleVisitMember = function (id) {
    if (!E.form) return;
    var list = Array.isArray(E.form.visitMembers) ? E.form.visitMembers.slice() : [];
    var i = list.indexOf(id);
    if (i >= 0) list.splice(i, 1); else list.push(id);
    E.form.visitMembers = list;
    E.applyVisitMembersToTitle();
    E.renderVisitBox();
  };
  E.prefixSegHtml = function (kind) {
    kind = kind || '';
    return '<div class="seg ev-prefix-seg" id="evPrefixSeg" role="group" aria-label="일정 머리말">' + E.PREFIXES.map(function (p) {
      var on = p.kind === kind;
      return '<button type="button" class="seg-btn' + (on ? ' active' : '') + '" data-pkind="' + p.kind + '" aria-pressed="' + (on ? 'true' : 'false') + '" onclick="TG.events.setPrefix(\'' + p.kind + '\')">' + C.esc(p.label) + '</button>';
    }).join('') + '</div>';
  };
  E.composeTitle = function (kind, extra) {
    if (C.fellowship && C.fellowship.composeEventTitle) return C.fellowship.composeEventTitle(kind, extra);
    var w = E.prefixWord(kind), x = String(extra == null ? '' : extra).trim();
    if (!w) return x;
    if (!x) return w;
    x = x.replace(/^\(([\s\S]*)\)$/, '$1').trim();
    return x ? (w + ' (' + x + ')') : w;
  };
  E.setPrefix = function (kind) {
    if (['dept', 'officer', 'visit'].indexOf(kind) < 0) kind = '';
    if (E.form) E.form.prefixKind = kind;
    var seg = C.$('evPrefixSeg');
    if (seg) Array.prototype.forEach.call(seg.querySelectorAll('.seg-btn'), function (b) {
      var on = (b.getAttribute('data-pkind') || '') === kind;
      b.classList.toggle('active', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    var inp = C.$('evTitle');
    if (inp) inp.setAttribute('placeholder', kind ? E.prefixPlaceholder(kind) : '예: 청년회 겨울 수련회');
    var sel = C.$('evFellowshipType');
    if (sel && kind) { try { sel.value = kind; } catch (e) {} }
    /* 1225-62 → 1225-67: 교제 내용(fellowshipNote) 입력칸은 부서교제(dept)일 때만 표시 — 없음·임원교제·부서심방은 숨김 */
    var fw = C.$('evFellowshipNoteWrap');
    if (fw) fw.style.display = (kind === 'dept') ? '' : 'none';
    E.updatePrefixPreview();
  };
  E.updatePrefixPreview = function () {
    E.syncAutoDistrict(true);
    E.syncVisitWrap();
    var prev = C.$('evPrefixPreview'); if (!prev) return;
    var kind = (E.form && E.form.prefixKind) || '';
    var inp = C.$('evTitle');
    var extra = inp ? String(inp.value || '').trim() : '';
    if (!kind) { prev.style.display = 'none'; prev.innerHTML = ''; return; }
    prev.style.display = '';
    prev.innerHTML = '저장 제목: <b>' + C.esc(E.composeTitle(kind, extra)) + '</b>';
  };
  /* 1225-79: 구역을 고르면(또는 제목에 'N구역'이 들어오면) 구역 칸 자동 채움 · 일정 종류 기본값을 「교회」로 자동 지정.
     사용자가 종류를 직접 바꾸면(_typeManual) 덮어쓰지 않는다. */
  E.onTypeChange = function () { E._typeManual = true; E.syncVisitWrap(); };
  E.onDistrictChange = function () {
    var d = E.normDistrict(C.val('evDistrict'));
    if (d) E._typeManual = false;
    E.syncAutoDistrict(false);
  };
  E.syncAutoDistrict = function (fromTitle) {
    var sel = C.$('evDistrict'), typ = C.$('evType'), inp = C.$('evTitle');
    if (!sel) return;
    var d = E.normDistrict(sel.value);
    if (!d && fromTitle && inp) {
      var m = /(?:^|[^0-9])(\d{1,2})\s*구역/.exec(String(inp.value || ''));
      if (m) {
        d = String(Number(m[1])) + '구역';
        for (var i = 0; i < sel.options.length; i++) if (sel.options[i].value === d) { sel.value = d; break; }
      }
    }
    if (d && typ && !E._typeManual && E.typeById('church')) { try { typ.value = 'church'; } catch (e) {} }
  };

  E.openForm = function (id, copyFrom) {
    if (!C.auth.isOfficer()) { C.toast('일정 추가·수정은 임원 이상만 할 수 있습니다.', 'info'); return; }
    /* 1223-19: 두 번째 인자에 { start, end } 객체를 넘기면 그 날짜로 미리 채운 새 일정 폼 (빈 날짜 칸 탭)
       preset 확장: { title, start, end, time, place, note, typeId, checklist, repeat, repeatUntil, fellowshipId }
       — 교제록 카드에서 등록하면 제목·날짜·장소·본문(→note)을 채우고 저장 시 fellowshipId로 연결 */
    var preset = (copyFrom && typeof copyFrom === 'object' && !Array.isArray(copyFrom)) ? copyFrom : null;
    if (preset) copyFrom = null;
    var src = null, isCopy = false;
    var raw = C.data.together_events || {};
    if (copyFrom) { src = raw[copyFrom] || null; isCopy = !!src; if (!src) { C.toast('일정을 찾을 수 없습니다.', 'error'); return; } }
    else if (id) { src = raw[id] || null; if (!src) { C.toast('일정을 찾을 수 없습니다.', 'error'); return; } }
    var types = E.types();
    var curType = (src && E.typeById(src.typeId)) ? src.typeId
      : ((preset && E.typeById(preset.typeId)) ? preset.typeId
        : ((E.state.typeId !== 'all' && E.typeById(E.state.typeId)) ? E.state.typeId : (types[0] ? types[0].id : '')));
    var title = src ? (src.title || '') + (isCopy ? ' (복사)' : '') : (preset ? (preset.title || '') : '');
    /* 1225-60: 기존 제목이 '부서교제'/'임원교제'/'부서심방'으로 시작하거나 fellowshipKind 가 있으면
       그 머리말 칩을 자동 선택하고 나머지 문자열을 추가글 칸(#evTitle)으로 채운다 */
    var initPrefix = '';
    if (C.fellowship && C.fellowship.parseEventTitle) {
      var parsedPrefix = C.fellowship.parseEventTitle({
        title: title,
        fellowshipKind: (src && !isCopy) ? (src.fellowshipKind || src.fellowshipPrefix || '') : ((preset && preset.fellowshipKind) || '')
      });
      initPrefix = parsedPrefix.kind || '';
      title = parsedPrefix.extra;
    }
    var start = (src && C.isYmd(src.start)) ? src.start : ((preset && C.isYmd(preset.start)) ? preset.start : C.today());
    var end = '';
    if (src) end = (C.isYmd(src.end) && src.end !== src.start) ? src.end : '';
    else if (preset && C.isYmd(preset.end)) end = preset.end;
    var rep = src ? E.repeatOf(src) : (preset ? E.repeatOf(preset) : 'none');
    var repUntil = src ? E.repeatUntilOf(src) : (preset ? E.repeatUntilOf(preset) : '');
    var checklist = E.checklistOf(src || preset || {}).map(function (x) { return { text: x.text, done: isCopy ? false : x.done }; });
    var initTime = src && src.time ? src.time : (preset && /^\d{2}:\d{2}$/.test(preset.time || '') ? preset.time : '');
    var initPlace = src ? (src.place || '') : (preset ? (preset.place || '') : '');
    var initNote = src ? (src.note || '') : (preset ? (preset.note || '') : '');
    /* 1225-58(추가): 일정 제목+교제내용(fellowshipNote) → 교제록 본문 기본값(일정이 최우선 · 1225-67 양방향 연동 복원) */
    var initFellowshipNote = src ? (src.fellowshipNote || '') : (preset ? (preset.fellowshipNote || '') : '');
    /* 1225-79: 구역 — 이미 저장된 district, 없으면 제목/메모의 'N구역' 패턴에서 감지해 미리 선택 */
    var initDistrict = src ? E.detectDistrict(Object.assign({}, src, { title: src.title || '' })) : (preset ? E.normDistrict(preset.district) : '');
    /* 복사본은 원본의 교제록 연결을 물려받지 않는다(preset으로 넘어온 연결만 저장) */
    var linkedF = (!isCopy && id) ? E.linkedFellowship(Object.assign({ id: id }, src || {}))
      : ((preset && preset.fellowshipId) ? E.linkedFellowship({ id: null, fellowshipId: preset.fellowshipId }) : null);
    /* 1225-94: 심방 부서원 체크 초기값 — 저장된 visitMemberIds 우선, 없으면(기존 데이터) 제목의 부서원 이름에서 추정 */
    var initVisitIds = src ? ((C.fellowship && C.fellowship.visitMemberIdsOf) ? C.fellowship.visitMemberIdsOf(src) : [])
      : ((preset && Array.isArray(preset.visitMemberIds)) ? preset.visitMemberIds.slice() : []);
    E.form = {
      id: isCopy ? null : (id || null), copyFrom: copyFrom || null, checklist: checklist,
      fellowshipId: linkedF ? linkedF.id : ((preset && preset.fellowshipId) || null), prefixKind: initPrefix,
      visitMembers: initVisitIds.slice(),
      ref: (!isCopy && id) ? ('event:' + id) : null,
      baseUpdatedAt: (!isCopy && id && src) ? Number(src.updatedAt || 0) : 0
    };
    E._typeManual = false;
    var typeSel = types.length
      ? '<label class="cfg-lab">일정 종류<select class="input" id="evType" onchange="TG.events.onTypeChange()">' + types.map(function (t) {
        return '<option value="' + C.esc(t.id) + '"' + (t.id === curType ? ' selected' : '') + '>' + C.esc(t.name) + '</option>';
      }).join('') + '</select></label>'
      : '<label class="cfg-lab">일정 종류<span class="muted small ev-no-type">종류 없음 (⚙️ 종류 설정에서 추가)</span></label>';
    var dOpts = ['<option value="">선택 안 함</option>'].concat(E.DISTRICTS.map(function (d) {
      return '<option value="' + d + '"' + (d === initDistrict ? ' selected' : '') + '>' + d + '</option>';
    }));
    if (initDistrict && E.DISTRICTS.indexOf(initDistrict) < 0) dOpts.push('<option value="' + C.esc(initDistrict) + '" selected>' + C.esc(initDistrict) + '</option>');
    var districtSel = '<label class="cfg-lab">구역 (선택) <span class="muted small">구역모임은 교회 태그로 표시</span><select class="input" id="evDistrict" onchange="TG.events.onDistrictChange()">' + dOpts.join('') + '</select></label>';
    var html = '' +
      '<div class="form-grid">' +
      typeSel +
      '<label class="cfg-lab">시간 (선택)<input class="input" id="evTime" type="time" value="' + C.esc(initTime) + '"></label>' +
      districtSel +
      '</div>' +
      '<label class="flabel" for="evTitle">제목 <span class="muted small" id="evTitleHint">머리말을 고르고 뒤에 추가글을 적어 주세요</span></label>' +
      E.prefixSegHtml(initPrefix) +
      '<input class="input" id="evTitle" type="text" placeholder="' + C.esc(initPrefix ? E.prefixPlaceholder(initPrefix) : '예: 청년회 겨울 수련회') + '" value="' + C.esc(title) + '" oninput="TG.events.updatePrefixPreview()">' +
      '<div class="ev-prefix-preview" id="evPrefixPreview"' + (initPrefix ? '' : ' style="display:none"') + '>' + (initPrefix ? ('저장 제목: <b>' + C.esc(E.composeTitle(initPrefix, title)) + '</b>') : '') + '</div>' +
      /* 1225-94: 심방일정 — 부서원 체크 영역 (체크하면 위 추가 내용 괄호에 (이름b, 이름s) 자동 반영) */
      '<div class="ev-visit-wrap" id="evVisitWrap"' + (initPrefix === 'visit' ? '' : ' style="display:none"') + '>' +
      '<div class="flabel">❤️ 심방 부서원 <span class="muted small">체크하면 제목 괄호에 (이름b, 이름s)로 자동 반영</span></div>' +
      '<div id="evVisitBox" class="ev-visit-box">' + E.visitBoxHtml() + '</div>' +
      '<div class="foot-note ev-visit-hint">체크한 부서원은 심방교제록 「심방 대상자」에 자동으로 체크되고, 출석부 부서원 현황의 심방 횟수에도 반영됩니다.</div>' +
      '</div>' +
      /* 1225-58(추가) → 1225-67: 제목 바로 아래 교제 내용(fellowshipNote) — 머리말이 「부서교제」일 때만 표시(나머지는 숨김)
         부서교제록 「교제 내용」(#fpContent)과 양방향 연동 — 달력·일정 카드·월간교제록에는 표시하지 않는다 */
      '<div id="evFellowshipNoteWrap" class="ev-fnote-wrap"' + (initPrefix === 'dept' ? '' : ' style="display:none"') + '>' +
      '<label class="flabel" for="evFellowshipNote">교제 내용 <span class="muted small">(부서교제록과 양방향 연동 · 달력엔 표시 안 됨)</span></label>' +
      '<textarea class="input textarea ev-fellowship-note" id="evFellowshipNote" rows="3" placeholder="부서교제록 교제 내용과 양방향 연동 (달력에는 표시되지 않음)">' + C.esc(initFellowshipNote) + '</textarea>' +
      '<div class="foot-note ev-fnote-hint">여기에 적으면 연결된 부서교제록 「교제 내용」에 그대로 들어가고, 교제록에서 고친 내용도 이 칸에 함께 반영돼요. 달력·일정 카드에는 표시되지 않아요.</div>' +
      '</div>' +
      '<div class="form-grid">' +
      '<label class="cfg-lab">시작일<input class="input" id="evStart" type="date" value="' + C.esc(start) + '"></label>' +
      '<label class="cfg-lab">종료일 (여러 날 · 선택)<input class="input" id="evEnd" type="date" value="' + C.esc(end) + '"></label>' +
      '</div>' +
      '<div class="form-grid">' +
      '<label class="cfg-lab">반복<select class="input" id="evRepeat">' + E.REPEATS.map(function (r) {
        return '<option value="' + r.id + '"' + (r.id === rep ? ' selected' : '') + '>' + C.esc(r.label) + '</option>';
      }).join('') + '</select></label>' +
      '<label class="cfg-lab">반복 종료일 (선택)<input class="input" id="evRepeatUntil" type="date" value="' + C.esc(repUntil) + '"></label>' +
      '</div>' +
      '<div class="foot-note ev-repeat-note">반복 종료일을 비우면 시작일부터 1년치까지 달력·홈에 표시됩니다. 원본 일정 하나를 수정·삭제하면 반복 전체에 반영됩니다.</div>' +
      '<label class="flabel" for="evPlace">장소 (선택)</label>' +
      '<input class="input" id="evPlace" type="text" placeholder="예: 교회 2층 청년부실" value="' + C.esc(initPlace) + '">' +
      '<label class="flabel" for="evNote">내용 / 메모 (선택)</label>' +
      '<textarea class="input textarea" id="evNote" rows="4" placeholder="일정 안내, 준비할 것, 참고 사항">' + C.esc(initNote) + '</textarea>' +
      '<div class="flabel">✅ 준비 체크리스트 <span class="muted small">항목을 추가해 두면 일정 카드에서 바로 체크할 수 있습니다</span></div>' +
      '<div id="evChkRows">' + checklist.map(function (x) { return E.chkRowHtml(x.text, x.done); }).join('') + '</div>' +
      '<button type="button" class="mini-btn ev-chk-row-add" id="evChkAddRowBtn" onclick="TG.events.formAddRow()">＋ 항목 추가</button>' +
      (linkedF ? '<div class="foot-note">📖 연결된 교제록: ' + C.esc(E.fellowshipLabel(linkedF)) + '</div>' : E.alsoFellowshipHtml(!E.form.id)) +
      '<div class="modal-actions"><button type="button" class="btn ghost" id="evFormCancelBtn" onclick="' + (E.form.id ? 'TG.events.cancelEdit()' : 'TG.closeModal()') + '">취소</button>' +
      '<button type="button" class="btn primary" id="evFormSaveBtn" onclick="TG.events.saveForm()">' + (E.form.id ? '수정 완료' : '저장') + '</button></div>';
    C.modal((isCopy ? '📄 일정 복사' : (E.form.id ? '✏️ 일정 수정' : '➕ 일정 추가')), html, {
      wide: true, id: 'evFormModal',
      onClose: function () { E._releaseFormLock(); E.form = null; }
    });
    E.setPrefix(initPrefix);
    if (E.form.id && C.editGuard) {
      E._formRef = E.form.ref; E._formBase = E.form.baseUpdatedAt;
      if (!C.editGuard.isHeld(E._formRef)) {
        C.editGuard.acquire(E._formRef, { baseUpdatedAt: E._formBase }).then(function (res) {
          if (!res || !res.ok) E._applyLockedForm(E._formRef, res && res.lock);
        });
      }
    } else { E._formRef = null; E._formBase = 0; }
  };
  E._formRef = null; E._formBase = 0;
  E._releaseFormLock = function () {
    if (E._formRef && C.editGuard) { try { C.editGuard.release(E._formRef); } catch (e) {} }
    E._formRef = null; E._formBase = 0;
  };
  E._applyLockedForm = function (ref, lock) {
    if (typeof document === 'undefined' || !document.querySelector) return;
    var box = document.querySelector('#modalRoot .modal-box'); if (!box) return;
    var body = box.querySelector('.modal-body');
    if (body && !C.$('egLockBanner')) {
      var b = document.createElement('div'); b.id = 'egLockBanner'; b.className = 'eg-lock-banner';
      b.textContent = C.editGuard.lockLabel(lock || { by: '다른 사용자' });
      body.insertBefore(b, body.firstChild);
    }
    Array.prototype.forEach.call(box.querySelectorAll('input, textarea, select, button'), function (el) {
      if (el.classList.contains('modal-x') || el.id === 'evFormCancelBtn') return;
      el.disabled = true;
    });
    var sb = C.$('evFormSaveBtn'); if (sb) sb.disabled = true;
  };
  E.cancelEdit = function () {
    E._releaseFormLock(); E.form = null;
    try { C.closeModal(); } catch (e) {}
    E.refresh();
  };
  E._reloadAfterConflict = async function () {
    E._releaseFormLock(); E.form = null;
    try { C.closeModal(); } catch (e) {}
    try { if (C.db && C.db.load) await C.db.load(); } catch (e) {}
    try { E.refresh(); } catch (e) {}
    C.toast('최신 내용을 불러왔습니다.', 'info');
  };
  E.saveForm = async function (force) {
    try {
      if (!C.auth.isOfficer()) { C.toast('일정 추가·수정은 임원 이상만 할 수 있습니다.', 'info'); return; }
      if (!E.form) return;
      var me = C.auth.me(); if (!me) throw new Error('로그인이 필요합니다.');
      var rawTitle = C.val('evTitle'), start = C.val('evStart'), end = C.val('evEnd');
      /* 1225-60 → 1225-64: 머리말 칩 + 추가글 → 저장 제목 '<머리말> (<추가글>)' 괄호 형식 (없음이면 입력 제목 그대로) */
      var prefixKind = (E.form && E.form.prefixKind) || '';
      if (['dept', 'officer', 'visit'].indexOf(prefixKind) < 0) prefixKind = '';
      /* 1225-94: 심방일정 — 체크한 부서원이 있으면 저장 직전 제목 괄호에 (이름b, 이름s) 를 한 번 더 맞춰 둔다 */
      if (E.isVisitForm() && E.form && Array.isArray(E.form.visitMembers)) { E.applyVisitMembersToTitle(); rawTitle = C.val('evTitle'); }
      var visitMode = E.isVisitForm();
      var origVisitEv = (E.form && E.form.id) ? ((C.data.together_events || {})[E.form.id] || null) : null;
      var visitMemberIds = null;
      if (visitMode) {
        var vSel = ((E.form && E.form.visitMembers) || []).slice();
        visitMemberIds = E.visitRoster().filter(function (r) { return vSel.indexOf(r.id) >= 0; }).map(function (r) { return r.id; });
      } else if (origVisitEv && Array.isArray(origVisitEv.visitMemberIds)) {
        visitMemberIds = origVisitEv.visitMemberIds.slice();
      }
      var title = prefixKind ? E.composeTitle(prefixKind, rawTitle) : rawTitle;
      var time = C.val('evTime'), place = C.val('evPlace'), note = C.val('evNote');
      /* 1225-62 → 1225-67: 교제 내용(fellowshipNote)은 부서교제(dept)일 때만 입력·저장 — 다른 머리말은 기존 DB 값 보존(숨김만) */
      var origIdEv = (E.form && E.form.id) ? E.form.id : null;
      var origNoteEv = origIdEv ? ((C.data.together_events || {})[origIdEv] || null) : ((E.form && E.form.copyFrom) ? ((C.data.together_events || {})[E.form.copyFrom] || null) : null);
      var fellowshipNote = (prefixKind === 'dept') ? C.val('evFellowshipNote') : (origNoteEv && typeof origNoteEv.fellowshipNote === 'string' ? origNoteEv.fellowshipNote : '');
      var types = E.types();
      var typeId = types.length ? C.val('evType') : '';
      if (typeId && !E.typeById(typeId)) typeId = types.length ? types[0].id : '';
      /* 1225-79: 구역 — 폼의 구역 칸 우선, 비여 있으면 제목의 'N구역' 패턴에서 추출 · 구역모임 기본 분류는 「교회」 */
      var district = E.normDistrict(C.val('evDistrict'));
      if (!district) {
        var mdEv = /(?:^|[^0-9])(\d{1,2})\s*구역/.exec(String(title || ''));
        if (mdEv) district = String(Number(mdEv[1])) + '구역';
      }
      if (district && !E._typeManual && E.typeById('church')) typeId = 'church';
      var repeat = C.val('evRepeat');
      if (['weekly', 'biweekly', 'monthly', 'yearly'].indexOf(repeat) < 0) repeat = 'none';
      var repeatUntil = C.val('evRepeatUntil');
      if (!C.isYmd(repeatUntil) || repeat === 'none') repeatUntil = '';
      if (!title) throw new Error('제목을 입력하세요.');
      if (!C.isYmd(start)) throw new Error('시작일을 선택하세요.');
      if (end && !C.isYmd(end)) throw new Error('종료일을 올바르게 선택하세요.');
      if (end && end < start) throw new Error('종료일은 시작일보다 빠를 수 없습니다.');
      if (repeat !== 'none' && repeatUntil && repeatUntil < start) throw new Error('반복 종료일은 시작일보다 빠를 수 없습니다.');
      if (time && !/^\d{2}:\d{2}$/.test(time)) time = '';
      var checklist = E._collectChecklist();
      var id = E.form ? E.form.id : null;
      var existingFellowshipId = C.val('evExistingFellowship') || null;
      var fellowshipId = (E.form ? (E.form.fellowshipId || null) : null) || existingFellowshipId;
      if (existingFellowshipId) {
        var pickedF = (C.data.together_fellowship || {})[existingFellowshipId];
        if (!pickedF) throw new Error('선택한 교제록을 찾을 수 없습니다.');
        var otherEv = (C.fellowship && C.fellowship.linkedEvent) ? C.fellowship.linkedEvent(Object.assign({ id: existingFellowshipId }, pickedF)) : null;
        if ((otherEv && otherEv.id !== id) || (pickedF.eventId && pickedF.eventId !== id)) throw new Error('이미 다른 일정과 연결된 교제록입니다.');
      }
      /* 동시 등록은 새 등록(복사 포함) + 아직 연결 없음일 때만 */
      var alsoBox = C.$('evAlsoFellowship');
      var alsoFellowship = !id && !fellowshipId && !!(alsoBox && alsoBox.checked);
      var fellowshipType = C.val('evFellowshipType');
      if (['dept', 'officer', 'visit'].indexOf(fellowshipType) < 0) fellowshipType = 'dept';
      var btn = C.$('evFormSaveBtn'); if (btn) btn.disabled = true;
      var refEv = id ? ('event:' + id) : null;
      var prevEvForBackup = id ? C.clone((C.data.together_events || {})[id] || null) : null;
      if (id && C.editGuard) {
        var baseEv = (E._formBase != null) ? E._formBase : Number((prevEvForBackup && prevEvForBackup.updatedAt) || 0);
        var lrEv = C.editGuard.isHeld(refEv) ? { ok: true } : await C.editGuard.acquire(refEv, { baseUpdatedAt: baseEv });
        if (!lrEv || !lrEv.ok) {
          E._applyLockedForm(refEv, lrEv && lrEv.lock);
          if (lrEv && lrEv.lock) C.toast(C.editGuard.lockLabel(lrEv.lock), 'info');
          else { if (!(lrEv && lrEv.code)) C.toast('수정 잠금을 얻지 못했습니다. 잠시 후 다시 시도해 주세요.', 'error'); if (btn) btn.disabled = false; }
          return;
        }
        if (!force) {
          var cfEv = await C.editGuard.checkConflict(refEv, baseEv);
          if (cfEv.conflict) {
            var choiceEv = await C.editGuard.promptConflict();
            if (choiceEv === 'cancel') { if (btn) btn.disabled = false; return; }
            if (choiceEv === 'reload') { await E._reloadAfterConflict(); return; }
            if (cfEv.remote) prevEvForBackup = C.clone(cfEv.remote);
          }
        }
        if (prevEvForBackup) await C.editGuard.saveBackup(refEv, prevEvForBackup, me);
      }
      var savedId = id;
      if (id) {
        /* 1225-58: 아래 db.patch가 로컬 미러 객체를 제자리에서 바꾸므로 수정 전 일정은 깊은 복사로 보관(직전 자동 본문 비교용) */
        var oldEvRaw = (C.data.together_events || {})[id] || null;
        var oldEv = oldEvRaw ? JSON.parse(JSON.stringify(oldEvRaw)) : null;
        var linkedBefore = oldEv ? E.linkedFellowship(Object.assign({ id: id }, oldEv)) : null;
        var patch = {
          title: title, typeId: typeId, start: start, end: (end && end !== start) ? end : '',
          time: time, place: place, note: note, fellowshipNote: fellowshipNote, fellowshipKind: prefixKind, checklist: checklist,
          repeat: repeat === 'none' ? '' : repeat, repeatUntil: repeatUntil,
          updatedAt: Date.now(), updatedBy: me.name || me.id
        };
        if (fellowshipId) patch.fellowshipId = fellowshipId;
        if (district || (prevEvForBackup && prevEvForBackup.district)) patch.district = district;
        /* 1225-94: 체크한 심방 부서원 id 저장 (심방 계열이 아니면 기존값 보존) */
        if (Array.isArray(visitMemberIds)) patch.visitMemberIds = visitMemberIds;
        await C.db.patch(E.PATH + '/' + id, patch);
        if (C.history) await C.history.log('event', id, 'update', title, prevEvForBackup || oldEv, Object.assign({}, prevEvForBackup || oldEv || {}, patch));
        /* 1225-58: 연결된 교제록은 날짜·제목·장소(·자동 본문)만 평탄 multi-path PATCH로 동기화(본문·참석자·사진·officerType 보존) */
        var syncKept = false, syncMoved = '', syncFailed = false, syncBodyKept = false;
        if (linkedBefore && C.fellowship && C.fellowship.syncLinkedRecord) {
          try {
            var probe = { id: id, title: title, typeId: typeId, start: start, end: (end && end !== start) ? end : '', time: time, place: place, note: note, fellowshipNote: fellowshipNote, fellowshipKind: prefixKind, district: district,
              visitMemberIds: Array.isArray(visitMemberIds) ? visitMemberIds : undefined };
            var sr = await C.fellowship.syncLinkedRecord(linkedBefore, probe, me, oldEv);
            if (sr && sr.kept) syncKept = true;
            if (sr && sr.changedTo) syncMoved = sr.changedTo;
            if (sr && sr.bodyKept) syncBodyKept = true;
          } catch (err) { syncFailed = true; }
        }
        if (syncKept) C.toast('일정은 수정됐지만 교제록에 쓴 내용이 있어 종류는 그대로 두었습니다.', 'info');
        else if (syncFailed) C.toast('일정이 수정됐지만 연결된 교제록 동기화에 실패했습니다.', 'error');
        else if (linkedBefore) C.toast(syncMoved ? ('일정이 수정되고 연결된 교제록을 ' + ({ dept: '부서 교제록', officer: '임원 교제록', visit: '심방 교제록' }[syncMoved] || '교제록') + '으로 옮겼습니다.') : (syncBodyKept ? '일정이 수정되어 연결된 교제록의 날짜·제목·장소를 동기화했습니다(직접 쓴 본문은 유지).' : '일정이 수정되어 연결된 교제록에 제목·교제내용까지 동기화했습니다.'), 'success');
        else C.toast('일정이 수정되었습니다.', 'success');
      } else {
        var rec = {
          title: title, typeId: typeId, start: start, end: (end && end !== start) ? end : '',
          time: time, place: place, note: note, fellowshipNote: fellowshipNote, fellowshipKind: prefixKind, checklist: checklist,
          repeat: repeat === 'none' ? '' : repeat, repeatUntil: repeatUntil,
          author: me.name || me.id, authorKey: me.key, createdAt: Date.now()
        };
        if (fellowshipId) rec.fellowshipId = fellowshipId;
        if (district) rec.district = district;
        if (Array.isArray(visitMemberIds)) rec.visitMemberIds = visitMemberIds;
        var key = await C.db.post(E.PATH, rec);
        savedId = key;
        if (key && C.history) await C.history.log('event', key, 'create', rec.title || title, null, rec);
        if (key) E.open[key] = true;
        var alsoErr = null, autoRes = null, autoCls = null;
        if (alsoFellowship) {
          try {
            if (!key) throw new Error('일정 키를 받지 못했습니다.');
            /* 1225-88: 부서교제록 교제 내용(body)은 일정 교제내용(fellowshipNote)과 동일 — 함께 등록에서도 바로 같은 값으로 */
            var alsoBody = (fellowshipType === 'dept') ? fellowshipNote : note;
            var alsoPeople = [];
            if (fellowshipType === 'visit' && C.fellowship && C.fellowship.visitMemberNamesOf) {
              alsoPeople = C.fellowship.visitMemberNamesOf({ title: title, visitMemberIds: Array.isArray(visitMemberIds) ? visitMemberIds : undefined });
            }
            var alsoRec = {
              type: fellowshipType, date: start, title: title, people: alsoPeople, place: place, body: alsoBody,
              author: me.name || me.id, authorKey: me.key, createdAt: Date.now(), eventId: key
            };
            var alsoFid = await C.db.post('together_fellowship', alsoRec);
            if (alsoFid && C.history) await C.history.log('fellowship', alsoFid, 'create', alsoRec.title || title, null, alsoRec);
            /* 1225-74: 교제록은 일정이 기준 — 일정.fellowshipId 도 같은 교제록 id 로 평탄 PATCH(양방향 일관) */
            if (alsoFid) { try { var alsoEp = {}; alsoEp[key + '/fellowshipId'] = alsoFid; await C.db.patch(E.PATH, alsoEp); } catch (err2) {} }
          } catch (err) { alsoErr = err; }
        } else if (key && !fellowshipId && C.fellowship && C.fellowship.classifyEvent) {
          /* 1225-58: 동행부 교제 일정이면 분류에 맞는 교제록에 eventId 연결 기록 자동 생성(본문=제목+교제내용) */
          try {
            var autoEv = { id: key, title: title, typeId: typeId, start: start, end: (end && end !== start) ? end : '', time: time, place: place, note: note, fellowshipNote: fellowshipNote, fellowshipKind: prefixKind, district: district,
              visitMemberIds: Array.isArray(visitMemberIds) ? visitMemberIds : undefined };
            autoCls = C.fellowship.classifyEvent(autoEv);
            if (autoCls) autoRes = await C.fellowship.createAutoRecordForEvent(autoEv, autoCls, me);
          } catch (err) { alsoErr = err; }
        }
        if (alsoErr) C.toast('일정은 저장됐지만 교제록 등록에 실패했습니다. 교제록 탭의 「📅 달력 일정 불러오기」로 다시 불러올 수 있습니다.', 'error');
        else if (alsoFellowship) C.toast('일정과 교제록이 함께 저장되었습니다.', 'success');
        else if (autoRes) C.toast('일정이 저장되고 ' + ({ dept: '부서 교제록', officer: '임원 교제록', visit: '심방 교제록' }[autoRes.type] || '교제록') + '에 자동 등록되었습니다.', 'success');
        else C.toast('일정이 저장되었습니다.', 'success');
      }
      /* 이미 같은 일정으로 연결된 교제록이면 eventId 되쓰기 불필요(불필요한 PATCH 방지) */
      if (fellowshipId && savedId && !(id && linkedBefore && linkedBefore.id === fellowshipId && linkedBefore.eventId === savedId)) {
        try { var linkBackP = {}; linkBackP[fellowshipId + '/eventId'] = savedId; await C.db.patch('together_fellowship', linkBackP); } catch (err) {}
      }
      if (id && C.editGuard) { try { await C.editGuard.release(refEv); } catch (e1) {} E._formRef = null; }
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
        var delEv = C.clone((C.data.together_events || {})[id] || null);
        await C.db.del(E.PATH + '/' + id);
        if (delEv && C.history) await C.history.log('event', id, 'delete', delEv.title || '', delEv, null);
        /* 1225-58: 일정을 지워도 사용자가 쓴 교제록은 유지 — eventId 연결만 평탄 PATCH 로 해제 */
        var unlinked = 0;
        if (C.fellowship && C.fellowship.unlinkEventRecords) {
          try { unlinked = await C.fellowship.unlinkEventRecords(id); } catch (err) {}
        }
        C.toast(unlinked ? '일정이 삭제되었습니다. 연결된 교제록은 그대로 유지됩니다.' : '일정이 삭제되었습니다.');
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

  /* ---------------- 1223-19: 달력 좌우 스와이프 달 이동 ----------------
     문서 캡처 단계에서 터치를 먼저 잡아 전파를 막는다 → core의 서브탭 스와이프(교제록 일정↔부서)보다 달력 이동이 우선 */
  (function () {
    if (typeof document === 'undefined' || !document.addEventListener) return;
    var sx = 0, sy = 0, st = 0, tracking = false;
    function inCal(e) {
      var t = e && e.target;
      if (!t) return false;
      try {
        if (t.closest) { if (t.closest('.ev-cal')) return true; }
        var p = t.parentElement;
        if (p && p.closest && p.closest('.ev-cal')) return true;
      } catch (err) {}
      return false;
    }
    function pt(e) {
      var t = (e && e.touches && e.touches[0]) || (e && e.changedTouches && e.changedTouches[0]);
      return t || null;
    }
    document.addEventListener('touchstart', function (e) {
      if (!inCal(e)) return;
      try { e.stopPropagation(); } catch (err) {}
      var t = pt(e);
      if (!t) { tracking = false; return; }
      sx = t.clientX; sy = t.clientY; st = Date.now(); tracking = true;
    }, { capture: true, passive: true });
    document.addEventListener('touchmove', function (e) {
      if (!inCal(e)) return;
      try { e.stopPropagation(); } catch (err) {}
    }, { capture: true, passive: true });
    document.addEventListener('touchend', function (e) {
      if (!inCal(e)) return;
      try { e.stopPropagation(); } catch (err) {}
      if (!tracking) return;
      tracking = false;
      var t = pt(e); if (!t) return;
      var dx = t.clientX - sx, dy = t.clientY - sy, dt = Date.now() - st;
      if (dt > 600 || Math.abs(dx) < 48 || Math.abs(dx) < Math.abs(dy) * 1.3) return;
      E.swipeCal(dx < 0 ? 1 : -1);
    }, { capture: true, passive: true });
    document.addEventListener('touchcancel', function (e) {
      if (!inCal(e)) return;
      tracking = false;
      try { e.stopPropagation(); } catch (err) {}
    }, { capture: true, passive: true });
  })();
})();
