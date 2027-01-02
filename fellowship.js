/* 동행부 앱 — 교제록: 부서 교제록 · 임원 교제록 · 심방 교제록 (together_fellowship) */
(function () {
  'use strict';
  var C = TG;
  var F = {};
  C.fellowship = F;

  F.TYPES = {
    events: { label: '일정', icon: '📅', tag: '일정', sub: '교회·청년회·동행부 일정' },
    dept: { label: '부서교제', icon: '👥', tag: '부서교제', sub: '부서 모임·행사에서 나눈 교제 기록' },
    officer: { label: '임원교제', icon: '🤝', tag: '임원교제', sub: '임원 모임에서 나눈 교제와 기도제목' },
    visit: { label: '심방교제', icon: '❤️', tag: '심방', sub: '부서원을 찾아가 나눈 심방 기록' },
    monthly: { label: '월간교제', icon: '📋', tag: '월간', sub: '월간 교제·심방 정리 (A4 1장 인쇄)' }
  };
  /* 1225-50: 서브탭 순서 — 일정 | 부서교제 | 임원교제 | 심방교제 | 월간교제(맨 마지막) · 탭마다 이모지 1개 */
  F.ORDER = ['events', 'dept', 'officer', 'visit', 'monthly'];
  F.state = {
    events: { q: '', from: '', to: '' },
    monthly: { q: '', from: '', to: '' },
    /* 1225-53: 임원교제는 3종 분류 필터(kind)를 함께 기억한다 */
    officer: { q: '', from: '', to: '', kind: '' },
    visit: { q: '', from: '', to: '' },
    dept: { q: '', from: '', to: '' }
  };
  F.form = null;

  /* ---------------- 교제록 임시저장 ----------------
     입력할 때마다 이 기기(localStorage)에 사용자·교제록별로 저장해, 팝업이 꺼져도
     다시 열면 이어서 쓸 수 있다. 저장 성공 시 지우고, 원래 값과 같으면 남기지 않는다. */
  F.draftKeyFor = function (type, id, presetEventId) {
    var me = C.auth.me();
    var who = (me && me.key) || 'anon';
    var which = id ? ('edit_' + id) : (presetEventId ? ('event_' + presetEventId) : ('new_' + type));
    return 'together_fellowship_draft_' + who + '_' + which;
  };
  F.loadDraft = function (key) {
    var d = C.lsGet ? C.lsGet(key, null) : null;
    if (!d || typeof d !== 'object' || Array.isArray(d)) return null;
    return {
      type: ['dept', 'officer', 'visit'].indexOf(d.type) >= 0 ? d.type : '',
      date: typeof d.date === 'string' ? d.date : '',
      title: typeof d.title === 'string' ? d.title : '',
      officerType: typeof d.officerType === 'string' ? d.officerType : '',
      place: typeof d.place === 'string' ? d.place : '',
      body: typeof d.body === 'string' ? d.body : '',
      people: Array.isArray(d.people) ? d.people.filter(function (x) { return typeof x === 'string'; }) : [],
      peopleAdd: typeof d.peopleAdd === 'string' ? d.peopleAdd : '',
      existingEventId: typeof d.existingEventId === 'string' ? d.existingEventId : '',
      alsoEvent: d.alsoEvent === true,
      eventTypeId: typeof d.eventTypeId === 'string' ? d.eventTypeId : ''
    };
  };
  F.captureDraft = function () {
    if (!F.form) return null;
    if (!C.$('fTitle')) return F.form.snapshot || null;
    var also = C.$('fAlsoEvent');
    var isOff53 = F.form.type === 'officer';
    return {
      type: F.form.type,
      date: C.val('fDate'),
      /* 1225-53: 임원교제 제목 = 선택한 임원교제 종류(3종) */
      title: isOff53 ? (F.form.officerType || '') : C.val('fTitle'),
      officerType: isOff53 ? (F.form.officerType || '') : '',
      place: C.val('fPlace'), body: F.bodyVal(),
      people: (F.form.people || []).slice(),
      peopleAdd: C.val('fPeopleAdd'),
      existingEventId: F.form.eventId || '',
      alsoEvent: !!(also && also.checked),
      eventTypeId: (also && also.checked) ? (C.val('fEventType') || '') : ''
    };
  };
  F.saveDraft = function () {
    if (!F.form || !F.form.draftKey) return;
    var snap = F.captureDraft();
    if (!snap) return;
    F.form.snapshot = snap;
    if (JSON.stringify(snap) === JSON.stringify(F.form.baseSnapshot)) {
      if (C.lsDel) C.lsDel(F.form.draftKey);
      return;
    }
    if (C.lsSet) C.lsSet(F.form.draftKey, Object.assign({ savedAt: Date.now() }, snap));
  };
  F.clearDraft = function () {
    if (!F.form) return;
    var type = F.form.type, id = F.form.id, base = F.form.basePreset || null;
    if (C.lsDel) C.lsDel(F.form.draftKey);
    F.form = null;
    F.openForm(type, id, Object.assign({}, base || {}, { _skipDraft: true }));
    C.toast('임시저장을 지웠습니다.', 'info');
  };
  F.bindDraftAutosave = function () {
    ['fDate', 'fPlace', 'fTitle', 'fBody', 'fPeopleAdd', 'fExistingEvent', 'fAlsoEvent', 'fEventType'].forEach(function (id) {
      var el = C.$(id);
      if (!el || !el.addEventListener) return;
      el.addEventListener('input', F.saveDraft);
      el.addEventListener('change', F.saveDraft);
    });
  };
  /* 펼침 상태(기본 접힘) — 카드 id별로 기억하고 목록 재렌더에도 유지 */
  F.open = {};

  F.isType = function (t) { return t === 'events' || t === 'monthly' || t === 'dept' || t === 'officer' || t === 'visit'; };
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
  /* ---------------- 1225-53 → 1225-54: 임원교제 태그(종류) 직접 설정 · 유형별 번호 매기기 ----------------
     1225-54: 이름·색상을 together_meta/officer_types ([{ id, name, color }]) 에서 직접 설정.
     기본 3종은 기존 하드코딩 값과 완전 호환(이름·분류·번호 그대로).
     기존 기록(officerType 이름만 있거나 제목 키워드만 있는 기록)은 officerTypeId → 이름 일치 → 키워드 → 기본(첫 태그) 순으로 안전하게 분류한다. */
  F.OFFICER_TYPES_PATH = 'together_meta/officer_types';
  F.OFFICER_TYPES_DEFAULT = [
    { id: 'dept_off', name: '동행부 임원교제', color: '#2563eb' },
    { id: 'all_off', name: '청년전체 임원교제', color: '#059669' },
    { id: 'head_off', name: '부서장 임원교제', color: '#7c3aed' }
  ];
  F.OFFICER_COLOR_PRESETS = [
    { key: 'blue', label: '파랑', color: '#2563eb' },
    { key: 'green', label: '초록', color: '#059669' },
    { key: 'purple', label: '보라', color: '#7c3aed' },
    { key: 'amber', label: '주황', color: '#d97706' },
    { key: 'red', label: '빨강', color: '#dc2626' },
    { key: 'teal', label: '청록', color: '#0891b2' },
    { key: 'pink', label: '분홍', color: '#db2777' },
    { key: 'slate', label: '회색', color: '#475569' }
  ];
  F.OFFICER_LEGACY_IDS = { '동행부 임원교제': 'dept_off', '청년전체 임원교제': 'all_off', '부서장 임원교제': 'head_off' };
  function ofHex(v) { return /^#[0-9a-fA-F]{6}$/.test(String(v || '')) ? String(v) : ''; }
  function ofDefaults() { return F.OFFICER_TYPES_DEFAULT.map(function (t) { return { id: t.id, name: t.name, color: t.color }; }); }
  F.officerTypes = function () {
    var meta = (C.data && C.data.together_meta) || {};
    var raw = meta.officer_types;
    if (raw == null) return ofDefaults();
    var list = [];
    if (Array.isArray(raw)) list = raw;
    else if (typeof raw === 'object') {
      list = Object.keys(raw).sort().map(function (k) {
        var v = raw[k];
        return (v && typeof v === 'object') ? Object.assign({ id: v.id || k }, v) : null;
      });
    }
    var out = [], seen = {};
    list.forEach(function (t) {
      if (!t || typeof t !== 'object' || Array.isArray(t)) return;
      var id = String(t.id || '').trim(), name = String(t.name || '').trim();
      if (!id || !name || seen[id]) return;
      seen[id] = 1;
      out.push({ id: id, name: name, color: ofHex(t.color) || '#475569' });
    });
    return out.length ? out : ofDefaults();
  };
  F.officerTypeById = function (id) {
    if (id == null || id === '') return null;
    var list = F.officerTypes();
    for (var i = 0; i < list.length; i++) if (list[i].id === String(id)) return list[i];
    return null;
  };
  F.officerDefaultId = function () { return F.officerTypes()[0].id; };
  /* 기존 코드·테스트 호환: 이름 배열 / 기본 이름을 그대로 읽는다 */
  Object.defineProperty(F, 'OFFICER_TYPES', { enumerable: true, get: function () { return F.officerTypes().map(function (t) { return t.name; }); } });
  Object.defineProperty(F, 'OFFICER_DEFAULT', { enumerable: true, get: function () { return F.officerTypes()[0].name; } });
  /* 이름이 바뀌어도 같은 태그 id(dept_off/all_off/head_off)로 옛 기본 이름을 계속 알아본다 */
  F.officerTypeIdFromName = function (raw) {
    var s = String(raw || '').trim();
    if (!s) return '';
    var list = F.officerTypes();
    for (var i = 0; i < list.length; i++) if (list[i].name === s) return list[i].id;
    var legacy = F.OFFICER_LEGACY_IDS[s];
    if (legacy && F.officerTypeById(legacy)) return legacy;
    return '';
  };
  F.officerTypeIdFromTitle = function (s) {
    var t = String(s || '').replace(/\s+/g, '');
    if (!t) return '';
    if (/부서장/.test(t)) return 'head_off';
    if (/청년전체|청년.*전체|전체임원/.test(t)) return 'all_off';
    if (/동행부/.test(t)) return 'dept_off';
    return '';
  };
  F.officerTypeFromTitle = function (s) {
    var id = F.officerTypeIdFromTitle(s);
    var rec = id ? F.officerTypeById(id) : null;
    return rec ? rec.name : '';
  };
  /* 기존 기록 호환: officerTypeId → officerType 이름 → 제목 키워드 → 기본 태그(첫 번째) */
  F.officerTypeIdOf = function (e) {
    if (!e) return F.officerDefaultId();
    var id = String(e.officerTypeId || '').trim();
    if (id && F.officerTypeById(id)) return id;
    var raw = String(e.officerType || '').trim();
    var byName = F.officerTypeIdFromName(raw);
    if (byName) return byName;
    var kw = F.officerTypeIdFromTitle(raw) || F.officerTypeIdFromTitle(e.title || e.org || '');
    if (kw && F.officerTypeById(kw)) return kw;
    return F.officerDefaultId();
  };
  F.officerTypeRecord = function (e) {
    var list = F.officerTypes(), id = F.officerTypeIdOf(e);
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return list[0];
  };
  F.officerTypeOf = function (e) { return F.officerTypeRecord(e).name; };
  /* 색상 틴트 — 고른 색을 흰색과 섞어 차분한 배경색 */
  F.officerTint = function (hex, t) {
    var h = ofHex(hex) || '#475569', n = parseInt(h.slice(1), 16);
    var r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255, k = (t == null ? 0.88 : t);
    function mx(c) { var v = Math.round(c + (255 - c) * k); return (v < 16 ? '0' : '') + v.toString(16); }
    return '#' + mx(r) + mx(g) + mx(b);
  };
  /* 유형별 독립 번호: 날짜 오름차순(같은 날은 작성순) → 가장 오래된 기록이 #1 · 검색/필터와 무관하게 전체 기준 */
  F.officerNumberMap = function () {
    var map = {};
    F.officerTypes().forEach(function (tp) {
      F.entries('officer').filter(function (e) { return F.officerTypeIdOf(e) === tp.id; })
        .sort(function (a, b) {
          return String(a.date || '').localeCompare(String(b.date || '')) ||
            (a.createdAt || 0) - (b.createdAt || 0) || String(a.id).localeCompare(String(b.id));
        })
        .forEach(function (e, i) { map[e.id] = i + 1; });
    });
    return map;
  };
  /* 분류 필터 칩 건수 — 검색어(q)까지 반영한 유형별 건수 · 전체 = 합계 (byType: 이름별 · byId: 태그 id별) */
  F.officerCounts = function () {
    var st = F.state.officer || {};
    var q = String(st.q || '').trim().toLowerCase();
    var byType = {}, byId = {}, total = 0;
    F.officerTypes().forEach(function (t) { byType[t.name] = 0; byId[t.id] = 0; });
    F.entries('officer').forEach(function (e) {
      if (!F._matchQuery(e, q)) return;
      var rec = F.officerTypeRecord(e);
      byType[rec.name] = (byType[rec.name] || 0) + 1;
      byId[rec.id] = (byId[rec.id] || 0) + 1;
      total++;
    });
    return { total: total, byType: byType, byId: byId };
  };
  F.filtered = function (type) {
    var st = F.state[type] || {};
    var q = String(st.q || '').trim().toLowerCase();
    var kind = (type === 'officer' && F.OFFICER_TYPES.indexOf(st.kind) >= 0) ? st.kind : '';
    return F.entries(type).filter(function (e) {
      if (!F._matchQuery(e, q)) return false;
      if (kind && F.officerTypeOf(e) !== kind) return false;
      return true;
    });
  };
  /* 1225-48: 포스터에서 적은 모임 이름·말씀·강사·명단·기도 부탁도 검색에 걸린다 */
  F._matchQuery = function (e, q) {
    if (!q) return true;
    var prayTxt = (Array.isArray(e.pray) ? e.pray : []).map(function (p) { return Array.isArray(p) ? p.join(' ') : ''; }).join(' ');
    var hay = [e.title, e.place, C.rich.toText(e.body || ''), e.author, (e.people || []).join(' '), e.date,
      e.org, e.topic, e.speaker, e.deptName, e.names, e.names2, e.cap, e.meetType, e.officerType, prayTxt].join(' ').toLowerCase();
    return hay.indexOf(q) >= 0;
  };

  /* 교제록 올린 순서 번호: 종류별로 가장 먼저 올린 글이 1번 (목록 표시 순서·검색과 무관) */
  F.orderMap = function (type) {
    var list = F.entries(type).slice().sort(function (a, b) {
      return (a.createdAt || 0) - (b.createdAt || 0) ||
        String(a.date || '').localeCompare(String(b.date || '')) ||
        String(a.id).localeCompare(String(b.id));
    });
    var map = {};
    list.forEach(function (e, i) { map[e.id] = i + 1; });
    return map;
  };
  /* ---------------- 1225-54: 심방교제 밴드용 복사 (한글 서수 · 날짜 오름차순 번호) ---------------- */
  /* 심방 번호: 날짜 오름차순(같은 날은 작성순) → 1, 2, 3… */
  F.visitNumberMap = function () {
    var map = {};
    F.entries('visit').slice().sort(function (a, b) {
      return String(a.date || '').localeCompare(String(b.date || '')) ||
        (a.createdAt || 0) - (b.createdAt || 0) || String(a.id).localeCompare(String(b.id));
    }).forEach(function (e, i) { map[e.id] = i + 1; });
    return map;
  };
  /* 1 → 첫번째, 2 → 두번째 … 10 → 열번째, 11 → 열한번째, 20 → 스무번째, 21 → 스물한번째, 30 → 서른번째 */
  F.korOrdinal = function (n) {
    n = Math.floor(Number(n) || 1); if (n < 1) n = 1;
    if (n >= 100) return n + '번째';
    var tens = ['', '열', '스물', '서른', '마흔', '쉰', '예순', '일흔', '여든', '아흔'];
    var ones = ['', '한', '두', '세', '네', '다섯', '여섯', '일곱', '여덟', '아홉'];
    if (n === 1) return '첫번째';
    if (n === 20) return '스무번째';
    var t = Math.floor(n / 10), o = n % 10;
    if (t === 0) return ones[o] + '번째';
    return tens[t] + (o ? ones[o] : '') + '번째';
  };
  /* 밴드에 바로 붙여넣게 정리한 심방 교제록 텍스트
     첫째 줄: 「{서수} 심방 {제목}」 — 제목에 이미 '번째 심방'/'번 심방'이 있으면 번호를 붙이지 않는다 */
  F.visitCopyText = function (e, num) {
    e = e || {};
    num = num || 1;
    var title = String(e.title || '').trim();
    var head;
    if (title && /번째\s*심방|번\s*심방/.test(title)) head = title;
    else head = F.korOrdinal(num) + ' 심방' + (title ? ' ' + title : '');
    var dv = C.isYmd(e.date) ? e.date : '';
    var when = (dv ? C.fmtDay(dv) : String(e.date || '').trim()) + (String(e.time || '').trim() ? ' ' + String(e.time).trim() : '');
    var place = String(e.place || '').trim();
    var names = F.visitPersonNames(e);
    var body = C.rich.toText(e.body || '').replace(/\r\n?/g, '\n').trim();
    var lines = [head, '일시 : ' + (when || '-'), '장소 : ' + (place || '-'), '참석자 : ' + (names.length ? names.join(', ') : '-')];
    if (body) { lines.push('교제내용 :'); lines.push(body); } else lines.push('교제내용 : -');
    return lines.join('\n');
  };
  F._copyText = function (text) {
    if (C.bible && C.bible.copyText) return C.bible.copyText(text);
    return new Promise(function (resolve) {
      try {
        if (window.navigator && navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(text).then(function () { resolve(true); }, function () { resolve(false); }); return;
        }
      } catch (e) {}
      var ok = false, ta = null;
      try {
        ta = document.createElement('textarea'); ta.value = text; ta.setAttribute('readonly', '');
        ta.style.position = 'fixed'; ta.style.top = '-1000px'; ta.style.opacity = '0';
        (document.body || document.documentElement).appendChild(ta); ta.select();
        ok = !!(document.execCommand && document.execCommand('copy'));
      } catch (e2) { ok = false; }
      if (ta && ta.parentNode) ta.parentNode.removeChild(ta);
      resolve(ok);
    });
  };
  F.copyVisit = function (id) {
    var e = (C.data.together_fellowship || {})[id];
    if (!e || e.type !== 'visit') return Promise.resolve(false);
    var num = F.visitNumberMap()[id] || 1;
    var text = F.visitCopyText(e, num);
    return F._copyText(text).then(function (ok) {
      if (ok) C.toast('밴드용으로 복사되었습니다.', 'success');
      else C.toast('복사하지 못했어요. 길게 눌러 복사해 주세요.', 'error');
      return !!ok;
    }, function () {
      C.toast('복사하지 못했어요. 길게 눌러 복사해 주세요.', 'error');
      return false;
    });
  };
  /* 1225-92: 편집기(`#fBody`)의 값을 저장 문자열로 — 서식 없으면 평문, 있으면 sanitize 된 HTML */
  F.bodyVal = function () {
    var el = C.$('fBody');
    if (!el) return '';
    return String(C.rich.fromEditor(el) || '').replace(/^\s+|\s+$/g, '');
  };
  /* 1225-91: 교제록 본문 입력칸 자동 확장 — 내용이 길어지면 CSS max-height 까지 늘고 그 뒤로는 내부 스크롤.
     레이아웃이 없는 환경(jsdom)에서는 scrollHeight 가 0 이라 아무것도 하지 않는다. */
  /* 1225-92: 본문 편집기가 contenteditable 리치 텍스트 편집기로 바뀌어도 같은 자동 확장을 쓴다 */
  F.autoGrow = function (el) {
    if (!el) return;
    var ce = (el.getAttribute && el.getAttribute('contenteditable') === 'true') || !!el.isContentEditable;
    if (el.tagName !== 'TEXTAREA' && !ce) return;
    try {
      el.style.height = 'auto';
      var sh = Number(el.scrollHeight) || 0;
      if (!sh) return;
      var max = 0;
      if (typeof window !== 'undefined' && window.getComputedStyle) {
        var mh = window.getComputedStyle(el).maxHeight;
        if (mh && /px$/.test(mh)) max = parseFloat(mh);
      }
      var h = sh + 2;
      if (max && h > max) h = max;
      el.style.height = h + 'px';
    } catch (e) {}
  };
  /* ---------------- 1225-91: 교제록 카드 공유 (부서·임원·심방) ----------------
     · 공유 버튼은 열람 가능한 사람이면 누구나 (수정 권한 없어도 표시 · DB 쓰기 0건)
     · 링크: C.link.fellowship(id, type) = https://…/TOGETHER/?tab=fellowship&subtab=<type>&fellow=<id>
       → 열면 해당 교제록 서브탭으로 이동해 그 카드를 자동 펼침·스크롤
     · navigator.share 우선 → 미지원·취소·실패 시 클립보드 복사 + 토스트 */
  F.SHARE_TYPE_LABEL = { dept: '부서교제록', officer: '임원교제록', visit: '심방교제록' };
  F.shareUrl = function (eOrId, type) {
    var id = (eOrId && typeof eOrId === 'object') ? eOrId.id : eOrId;
    var tp = (eOrId && typeof eOrId === 'object') ? eOrId.type : type;
    return C.link.fellowship(id, tp);
  };
  F.sharePeople = function (e) {
    if (!e) return [];
    if (e.type === 'visit') return F.visitPersonNames(e);
    return F.dedupePeople(e.people || []);
  };
  /* 1225-92: 공유 문구는 항상 깔끔한 평문 — 리치 HTML 은 C.rich.toText(☐/☑ · • · 1. · ────────)로 벗긴다 */
  F.shareContent = function (e) {
    if (!e) return '';
    var body = (e.type === 'dept') ? F.pureRecordText(e) : C.rich.toText(e.body || e.content || '');
    return String(body || '').replace(/\r\n?/g, '\n').trim();
  };
  F.shareTitle = function (e) {
    e = e || {};
    var tp = F.SHARE_TYPE_LABEL[e.type] || '교제록';
    return '동행부 ' + tp + ' · ' + F.recordDisplayTitle(e);
  };
  F.shareSummary = function (e) {
    e = e || {};
    var tp = F.SHARE_TYPE_LABEL[e.type] || '교제록';
    var lines = ['📖 동행부 ' + tp];
    var dv = C.isYmd(e.date) ? C.fmtDay(e.date) : String(e.date || '').trim();
    if (dv) lines.push('📅 ' + dv + (String(e.time || '').trim() ? ' ' + String(e.time).trim() : ''));
    lines.push('📌 ' + F.recordDisplayTitle(e));
    var people = F.sharePeople(e);
    lines.push('👥 ' + (people.length ? '참석 ' + people.length + '명 — ' + people.join(', ') : '참석자 기록 없음'));
    if (String(e.place || '').trim()) lines.push('📍 ' + String(e.place).trim());
    var content = F.shareContent(e);
    if (content) { lines.push(''); lines.push('💬 ' + content); }
    if (String(e.author || '').trim()) { lines.push(''); lines.push('✍️ 작성자 ' + String(e.author).trim()); }
    return lines.join('\n');
  };
  F.shareText = function (e) { return F.shareSummary(e) + '\n\n🔗 앱에서 보기\n' + F.shareUrl(e); };
  F.sharePayload = function (e) { return { title: F.shareTitle(e), text: F.shareSummary(e), url: F.shareUrl(e), full: F.shareText(e) }; };
  F._lastShare = null;
  F.shareRecord = async function (id) {
    var raw = (C.data.together_fellowship || {})[id];
    if (!raw || typeof raw !== 'object' || ['dept', 'officer', 'visit'].indexOf(raw.type) < 0) {
      C.toast('교제록을 찾을 수 없습니다.', 'error');
      return { ok: false, method: 'missing' };
    }
    var rec = Object.assign({ id: id }, raw);
    var payload = F.sharePayload(rec);
    var res = { ok: true, method: 'clipboard', url: payload.url, text: payload.full, title: payload.title, summary: payload.text, cancelled: false };
    try {
      if (typeof navigator !== 'undefined' && navigator.share) {
        try {
          await navigator.share({ title: payload.title, text: payload.text, url: payload.url });
          res.method = 'share';
          F._lastShare = res;
          return res;
        } catch (err) {
          if (err && err.name === 'AbortError') res.cancelled = true;
        }
      }
      var copied = false;
      try { copied = await F._copyText(payload.full); } catch (e1) { copied = false; }
      res.method = copied ? 'clipboard' : 'fail';
      res.ok = !!copied;
      F._lastShare = res;
      C.toast(copied ? '교제록 링크를 복사했어요. 카톡에 붙여넣어 보내 보세요.' : '공유 링크를 복사하지 못했습니다.', copied ? 'success' : 'error');
      return res;
    } catch (e) {
      res.ok = false; res.method = 'fail'; F._lastShare = res;
      C.toast('공유하지 못했습니다.', 'error');
      return res;
    }
  };
  /* 이름의 b(형제)/s(자매) 구분 — 부서원 명단 우선, 없으면 이름 끝 b/s 표시로 판정 */
  function memberGender(name) {
    var mem = C.data.together_members || {};
    for (var k in mem) {
      var m = mem[k]; if (!m) continue;
      var dn = (C.attendance && C.attendance.displayName) ? C.attendance.displayName(m) : (m.name || '');
      if (m.name === name || dn === name) return (m.gender === 'b' || m.gender === 's') ? m.gender : '';
    }
    var str = String(name || '');
    if (/[가-힣][bBsS]$/.test(str)) return str.slice(-1).toLowerCase();
    return '';
  }
  F.personCls = function (name) {
    var g = memberGender(name);
    return g ? ' person-' + g : '';
  };

  /* onclick="..." 안의 JS 문자열용 이스케이프 (events.jsq와 동일) */
  F.jsq = function (s) {
    return String(s == null ? '' : s).replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/</g, '&lt;').replace(/"/g, '&quot;');
  };

  /* 1225-74: 일정.fellowshipId 가 실제로 존재하는 교제록을 가리키는지 — 삭제된 교제록을 가리키는 값은 '연결 없음'으로 본다 */
  F.fellowshipRefExists = function (fid) {
    if (!fid) return false;
    var f = (C.data.together_fellowship || {})[fid];
    return !!f && typeof f === 'object' && !Array.isArray(f);
  };
  /* ---------------- 일정 연동 ----------------
     연결은 양방향 중 한쪽만 있어도 인정한다: 교제록.eventId → 일정, 또는 일정.fellowshipId → 교제록 */
  F.linkedEvent = function (entryOrId) {
    var entry = (entryOrId && typeof entryOrId === 'object') ? entryOrId : (C.data.together_fellowship || {})[entryOrId];
    var fid = (entryOrId && typeof entryOrId === 'object') ? entryOrId.id : entryOrId;
    var events = C.data.together_events || {};
    function valid(ev) { return !!ev && typeof ev === 'object' && !Array.isArray(ev) && typeof ev.title === 'string' && C.isYmd(ev.start); }
    if (entry && entry.eventId && valid(events[entry.eventId])) return Object.assign({ id: entry.eventId }, events[entry.eventId]);
    if (!fid) return null;
    var best = null;
    for (var k in events) {
      if (!Object.prototype.hasOwnProperty.call(events, k) || k.charAt(0) === '_') continue;
      var ev = events[k];
      if (!valid(ev) || ev.fellowshipId !== fid) continue;
      if (!best || (ev.createdAt || 0) > (best.createdAt || 0)) best = Object.assign({ id: k }, ev);
    }
    return best;
  };
  /* 아직 교제록과 연결되지 않은 등록 일정 (다가오는 일정 먼저, 지난 일정은 최근순) */
  F.unlinkedEvents = function () {
    var events = C.data.together_events || {}, out = [], today = C.today();
    for (var k in events) {
      if (!Object.prototype.hasOwnProperty.call(events, k) || k.charAt(0) === '_') continue;
      var ev = events[k];
      if (!ev || typeof ev !== 'object' || Array.isArray(ev) || typeof ev.title !== 'string' || !C.isYmd(ev.start)) continue;
      var obj = Object.assign({ id: k }, ev);
      var linked = (C.events && C.events.linkedFellowship) ? C.events.linkedFellowship(obj) : null;
      if (linked || F.fellowshipRefExists(ev.fellowshipId)) continue;
      out.push(obj);
    }
    out.sort(function (a, b) {
      var af = a.start >= today, bf = b.start >= today;
      if (af !== bf) return af ? -1 : 1;
      return af ? a.start.localeCompare(b.start) : b.start.localeCompare(a.start);
    });
    return out;
  };
  F.eventLabel = function (ev) {
    var range = ev.start + (ev.end && ev.end !== ev.start ? ' ~ ' + ev.end : '');
    return range + ' · ' + F.eventDisplayTitle(ev);
  };
  /* ---------------- 1225-61: 연결된 일정 교체·연동 해제 ----------------
     · 교제록(eventId) ↔ 달력 일정 연결을 언제든 해제(null)하거나 다른 일정으로 교체할 수 있다.
     · 연결 상태 표시: 「📅 M/D (요일) 제목」 · 일정이 사라진 끊긴 연결은 「연결된 일정 없음 (삭제됨)」
     · 해제·교체는 eventId 연결 필드만 평탄 multi-path PATCH — 교제록 body·people·photos·일정 원본은 절대 건드리지 않는다. */
  F.eventLinkValid = function (ev) {
    return !!ev && typeof ev === 'object' && !Array.isArray(ev) && typeof ev.title === 'string' && C.isYmd(ev.start);
  };
  F.eventLinkStateOf = function (pendingId) {
    var id = String(pendingId || '');
    if (!id) return { status: 'none', eventId: '', ev: null };
    var ev = (C.data.together_events || {})[id];
    if (F.eventLinkValid(ev)) return { status: 'linked', eventId: id, ev: Object.assign({ id: id }, ev) };
    return { status: 'dangling', eventId: id, ev: null };
  };
  F.eventLinkLine = function (ev) {
    if (!ev || !F.eventLinkValid(ev)) return '연결된 일정 없음 (삭제됨)';
    return '📅 ' + F._fmMd(ev.start) + ' ' + F.eventDisplayTitle(ev);
  };
  /* 교체 후보 — 현재 연결 일정 제외 · 다른 교제록에 이미 연결된 일정 제외.
     같은 교제 분류(F.classifyEvent.type === type) 일정을 먼저, 나머지는 「전체 일정」 그룹으로. */
  F.replaceEventGroups = function (type, currentEventId, recordId) {
    var events = C.data.together_events || {};
    var same = [], other = [];
    for (var k in events) {
      if (!Object.prototype.hasOwnProperty.call(events, k) || k.charAt(0) === '_') continue;
      var ev = events[k];
      if (!F.eventLinkValid(ev)) continue;
      if (currentEventId && k === currentEventId) continue;
      var obj = Object.assign({ id: k }, ev);
      var lf = (C.events && C.events.linkedFellowship) ? C.events.linkedFellowship(obj) : null;
      if (lf && lf.id !== recordId) continue;
      if (ev.fellowshipId && ev.fellowshipId !== recordId && F.fellowshipRefExists(ev.fellowshipId)) continue;
      var cls = F.classifyEvent(obj);
      if (cls && cls.type === type) same.push(obj); else other.push(obj);
    }
    var cmp = function (a, b) { return String(a.start || '').localeCompare(String(b.start || '')) || (a.createdAt || 0) - (b.createdAt || 0); };
    same.sort(cmp); other.sort(cmp);
    return { same: same, other: other };
  };
  F.eventPickOptionHtml = function (ev) {
    return '<option value="' + C.esc(ev.id) + '">' + C.esc(F._fmMd(ev.start) + ' ' + F.eventDisplayTitle(ev)) + '</option>';
  };
  /* 선택 드롭다운 옵션 — 현재 연결(있으면 맨 위 선택) · 연결 안 함 · 같은 분류 일정 · 전체 일정 */
  F.eventLinkOptionsHtml = function (ctx) {
    ctx = ctx || {};
    var st = F.eventLinkStateOf(ctx.pendingId);
    var groups = F.replaceEventGroups(ctx.type, ctx.picking ? st.eventId : '', ctx.recordId || null);
    var html = '';
    if (st.status === 'linked') html += '<option value="' + C.esc(st.eventId) + '" selected disabled>현재 연결 · ' + C.esc(F._fmMd(st.ev.start) + ' ' + F.eventDisplayTitle(st.ev)) + '</option>';
    else if (st.status === 'dangling') html += '<option value="' + C.esc(st.eventId) + '" selected disabled>연결된 일정 없음 (삭제됨)</option>';
    html += '<option value=""' + (st.status === 'none' ? ' selected' : '') + '>연결 안 함</option>';
    if (groups.same.length) html += '<optgroup label="' + C.esc((F.TYPES[ctx.type] ? F.TYPES[ctx.type].label : '이 교제') + ' 일정') + '">' + groups.same.map(F.eventPickOptionHtml).join('') + '</optgroup>';
    if (groups.other.length) html += '<optgroup label="전체 일정">' + groups.other.map(F.eventPickOptionHtml).join('') + '</optgroup>';
    if (!groups.same.length && !groups.other.length) html += '<option value="" disabled>교체할 다른 일정이 없습니다</option>';
    return html;
  };
  /* 새 교제록일 때만: 일정도 함께 등록 체크박스 + 일정 종류 */
  F.alsoEventRowHtml = function (draft) {
    var types = (C.events && C.events.types) ? C.events.types() : [];
    var opts = types.length
      ? types.map(function (t) { return '<option value="' + C.esc(t.id) + '"' + (draft && draft.eventTypeId === t.id ? ' selected' : '') + '>' + C.esc(t.name) + '</option>'; }).join('')
      : '<option value="">미분류</option>';
    var on = !!(draft && draft.alsoEvent && !draft.existingEventId);
    return '<div class="form-grid">' +
      '<label class="keep-line"><input type="checkbox" id="fAlsoEvent"' + (on ? ' checked' : '') + ' onchange="TG.fellowship.toggleAlsoEvent(this.checked)"> 일정도 함께 등록</label>' +
      '<label class="cfg-lab">일정 종류<select class="input" id="fEventType"' + (on ? '' : ' disabled') + '>' + opts + '</select></label>' +
      '</div>';
  };
  /* 일정 연동 박스(폼 모달·부서 포스터 공용) — 현재 연결 표시 + 교체/연동 해제 + (교체 중이거나 미연결이면) 선택 드롭다운 */
  F.eventLinkBoxHtml = function (ctx) {
    ctx = ctx || {};
    var st = F.eventLinkStateOf(ctx.pendingId);
    var canEdit = ctx.canEdit !== false;
    var picking = !!ctx.picking;
    var origId = ctx.origId == null ? null : String(ctx.origId || '');
    var curId = String(ctx.pendingId || '');
    var changed = origId !== null && origId !== curId;
    var isPoster = ctx.kind === 'poster';
    /* 1225-62: 부서교제 포스터 — 포스터 미반영 칸 정리: 연동된 일정 한 줄(+교체·연동 해제)만 남긴다.
       미연결이면 아무것도 그리지 않고, 드롭다운·일정도 함께 등록·일정 종류 옵션은 포스터에는 두지 않는다.
       (교체 버튼을 누른 뒤의 일정 선택 드롭다운만 교체 흐름의 일부로 유지) */
    if (isPoster && st.status === 'none' && !picking && !changed) return '';
    var html = '<div class="f-evlink' + (st.status === 'dangling' ? ' is-gone' : '') + '" id="fEventLink" data-status="' + st.status + '">';
    if (st.status === 'none') {
      html += '<div class="f-evcur none" id="fEvCur"><span class="f-evcur-txt muted" id="fEvCurTxt">연결 안 함</span></div>';
    } else {
      html += '<div class="f-evcur' + (st.status === 'dangling' ? ' gone' : '') + '" id="fEvCur">' +
        '<span class="f-evcur-txt" id="fEvCurTxt">' + C.esc(st.status === 'linked' ? F.eventLinkLine(st.ev) : '연결된 일정 없음 (삭제됨)') + '</span>' +
        (canEdit ? '<span class="f-evcur-acts">' +
          '<button type="button" class="mini-btn" id="fEvReplaceBtn" onclick="TG.fellowship.eventLinkReplace()">교체</button>' +
          '<button type="button" class="mini-btn danger" id="fEvUnlinkBtn" onclick="TG.fellowship.eventLinkUnlink()">연동 해제</button>' +
        '</span>' : '') + '</div>';
    }
    if (changed && canEdit) {
      html += '<div class="f-evlink-pending muted small" id="fEvPendingHint">' +
        (curId ? (origId ? '저장하면 이 일정으로 교체돼요.' : '저장하면 이 일정과 연결돼요.') : '저장하면 일정 연동이 해제돼요. 교제록 내용·사진은 그대로 남아요.') + '</div>';
    }
    if (canEdit && (picking || (!isPoster && st.status === 'none'))) {
      html += '<label class="cfg-lab" for="fExistingEvent">' + (picking ? '📅 교체할 일정 선택' : '📅 등록된 일정 선택') + '</label>' +
        '<select class="input" id="fExistingEvent" onchange="TG.fellowship.pickExistingEvent(this.value)">' + F.eventLinkOptionsHtml(ctx) + '</select>';
      if (picking) html += '<div class="f-evlink-hint muted small" id="fEvPickHint">다른 일정을 고르면 저장할 때 연결이 교체돼요.</div>';
    }
    if (canEdit && ctx.isNew && st.status === 'none' && !isPoster) html += F.alsoEventRowHtml(ctx.draft);
    html += '</div>';
    return html;
  };
  F.currentFormLinkCtx = function () {
    if (!F.form) return null;
    return {
      kind: 'form', type: F.form.type, recordId: F.form.id || null, isNew: !F.form.id,
      pendingId: F.form.eventId || '', origId: F.form.eventOrigId || '', picking: !!F.form.linkPicking, canEdit: true,
      draft: { alsoEvent: !!(C.$('fAlsoEvent') && C.$('fAlsoEvent').checked), eventTypeId: C.val('fEventType') || '', existingEventId: '' }
    };
  };
  F.formLinkBoxHtml = function () {
    var c = F.currentFormLinkCtx();
    return c ? F.eventLinkBoxHtml(c) : '';
  };
  F._posterLink = null;
  F.posterLinkBoxHtml = function () {
    var s = F._posterLink;
    if (!s) return '';
    return F.eventLinkBoxHtml({
      kind: 'poster', type: 'dept', recordId: s.recordId || null, isNew: !!s.isNew,
      pendingId: s.pendingId || '', origId: s.origId || '', picking: !!s.picking, canEdit: s.canEdit !== false, draft: null
    });
  };
  /* 지금 열려 있는 편집 화면(폼 모달 또는 부서 포스터)의 일정 연결 상태 핸들 */
  F._linkHandle = function () {
    var pbox = (typeof document !== 'undefined' && document.getElementById) ? document.getElementById('fpEventIn') : null;
    if (pbox && F._posterLink) {
      var s = F._posterLink;
      return {
        kind: 'poster',
        getPending: function () { return s.pendingId || ''; }, setPending: function (v) { s.pendingId = v || ''; },
        getPicking: function () { return !!s.picking; }, setPicking: function (b) { s.picking = !!b; },
        recordId: s.recordId || null, type: 'dept', origId: s.origId || '',
        render: function () { var b = document.getElementById('fpEventIn'); if (b) b.innerHTML = F.posterLinkBoxHtml(); }
      };
    }
    if (F.form && F.form.type !== 'dept') {
      return {
        kind: 'form',
        getPending: function () { return F.form.eventId || ''; }, setPending: function (v) { F.form.eventId = v || ''; },
        getPicking: function () { return !!F.form.linkPicking; }, setPicking: function (b) { F.form.linkPicking = !!b; },
        recordId: F.form.id || null, type: F.form.type, origId: F.form.eventOrigId || '',
        render: function () { var b = C.$('fEventLinkBox'); if (b) b.innerHTML = F.formLinkBoxHtml(); }
      };
    }
    return null;
  };
  F.eventLinkReplace = function () {
    var h = F._linkHandle(); if (!h) return;
    if (h.kind === 'poster' && F._posterLink && F._posterLink.canEdit === false) return;
    h.setPicking(true); h.render();
    try { var sel = C.$('fExistingEvent'); if (sel && sel.focus) sel.focus(); } catch (e) {}
    if (h.kind === 'form') F.saveDraft();
  };
  F.eventLinkUnlink = function () {
    var h = F._linkHandle(); if (!h) return;
    if (h.kind === 'poster' && F._posterLink && F._posterLink.canEdit === false) return;
    if (!h.getPending() && !h.getPicking()) return;
    h.setPending(''); h.setPicking(false); h.render();
    C.toast('저장하면 일정 연동이 해제됩니다. 교제록 내용·사진은 그대로 남아요.', 'info');
    if (h.kind === 'form') F.saveDraft();
  };
  /* 1225-61: 연결 필드만 평탄 multi-path PATCH — 해제(null)·교체(newId) 공용.
     together_fellowship: recId/eventId 만 변경. together_events: 옛 일정의 fellowshipId 가 이 교제록을 가리켰을 때만 null,
     새 일정에는 fellowshipId=recId. 일정 원본(제목·날짜·장소·메모·교제내용·체크리스트)과 교제록 body·people·photos 는 그대로 둔다. */
  F.writeEventFellowship = async function (eventId, recId) {
    if (!eventId || !recId) return;
    var ev = (C.data.together_events || {})[eventId];
    if (ev && ev.fellowshipId === recId) return;
    var p = {}; p[eventId + '/fellowshipId'] = recId;
    try { await C.db.patch('together_events', p); } catch (err) {}
  };
  F.applyEventLinkPatch = async function (recId, oldEventId, newEventId) {
    if (!recId) return false;
    oldEventId = String(oldEventId || ''); newEventId = String(newEventId || '');
    if (oldEventId === newEventId) return false;
    var fp = {}; fp[recId + '/eventId'] = newEventId || null;
    await C.db.patch('together_fellowship', fp);
    var ep = {}, events = C.data.together_events || {};
    if (oldEventId && oldEventId !== newEventId) {
      var oldEv = events[oldEventId];
      if (oldEv && oldEv.fellowshipId === recId) ep[oldEventId + '/fellowshipId'] = null;
    }
    if (newEventId) {
      var newEv = events[newEventId];
      if (newEv && newEv.fellowshipId !== recId) ep[newEventId + '/fellowshipId'] = recId;
    }
    if (Object.keys(ep).length) { try { await C.db.patch('together_events', ep); } catch (err) {} }
    return true;
  };
  /* 카드 상세 버튼: 연결 있으면 누구나 보기(열람 전용 포함), 없으면 임원 이상만 등록/기존 일정 선택 */
  F.eventBtnHtml = function (e, officer, compact) {
    var linked = F.linkedEvent(e);
    if (!linked && !officer) return '';
    var btn = '<button type="button" class="mini-btn" id="fEventBtn_' + C.esc(e.id) + '" onclick="TG.fellowship.openEvent(\'' + F.jsq(e.id) + '\')">' +
      (linked ? '📅 일정 보기' : '📅 일정 등록') + '</button>';
    /* 1225-50: 펼친 부서 교제록 카드의 아이콘 줄은 한 줄 — 기존 일정 연결은 ✏️ 수정 화면의 「등록된 일정 선택」에서 한다 */
    if (!linked && !compact) btn += '<button type="button" class="mini-btn" id="fEventPick_' + C.esc(e.id) + '" onclick="TG.fellowship.pickEvent(\'' + F.jsq(e.id) + '\')">📅 기존 일정 선택</button>';
    return btn;
  };
  /* 일정 태그(종류) — 선택 목록 필터·그룹용. 삭제된 종류는 미분류로 본다 */
  F.eventTagOf = function (ev) {
    return (C.events && C.events.typeOf) ? C.events.typeOf(ev) : { id: (ev && ev.typeId) || '', name: '미분류' };
  };
  /* 교제록 상세에서 등록된 일정을 골라 연결 — 태그별 칩 + 검색으로 좁혀 본다 */
  F.pickEvent = function (id) {
    if (!C.auth.isOfficer()) { C.toast('일정 연결은 임원 이상만 할 수 있습니다.', 'info'); return; }
    var e = (C.data.together_fellowship || {})[id];
    if (!e) { C.toast('교제록을 찾을 수 없습니다.', 'error'); return; }
    if (F.linkedEvent(Object.assign({ id: id }, e))) { C.toast('이미 일정과 연결되어 있습니다.', 'info'); return; }
    var list = F.unlinkedEvents();
    F._pickTag = 'all'; F._pickQ = '';
    var counts = {};
    list.forEach(function (ev) { var tid = F.eventTagOf(ev).id || '__none'; counts[tid] = (counts[tid] || 0) + 1; });
    var tagList = ((C.events && C.events.types) ? C.events.types() : []).filter(function (t) { return counts[t.id]; });
    if (counts.__none) tagList.push({ id: '__none', name: '미분류' });
    var chips = list.length ? '<div class="chip-row link-pick-chips" id="fPickChips">' +
      '<button type="button" class="chip active" data-tag="all" onclick="TG.fellowship.setPickTag(\'all\')">전체 ' + list.length + '</button>' +
      tagList.map(function (t) {
        return '<button type="button" class="chip" data-tag="' + C.esc(t.id) + '" onclick="TG.fellowship.setPickTag(\'' + F.jsq(t.id) + '\')">' + C.esc(t.name) + ' ' + counts[t.id] + '</button>';
      }).join('') + '</div>' : '';
    var rows = list.length ? list.map(function (ev) {
      var tag = F.eventTagOf(ev);
      return '<button type="button" class="btn ghost link-pick-item" data-tag="' + C.esc(tag.id || '__none') + '" data-search="' + C.esc((tag.name + ' ' + F.eventLabel(ev) + ' ' + (ev.place || '')).toLowerCase()) + '" onclick="TG.fellowship.linkEvent(\'' + F.jsq(id) + '\',\'' + F.jsq(ev.id) + '\')">' + C.esc('[' + tag.name + '] ' + F.eventLabel(ev)) + '</button>';
    }).join('') + '<div class="empty" id="fPickEmpty" style="display:none">이 태그·검색에 맞는 일정이 없습니다.</div>'
      : '<div class="empty">연결할 수 있는 등록 일정이 없습니다.</div>';
    C.modal('📅 기존 일정 선택', '<input class="input" type="search" placeholder="🔍 일정 제목·날짜 검색" oninput="TG.fellowship.filterPick(this.value)">' + chips +
      '<div class="link-pick-list" id="fPickList">' + rows + '</div>', { wide: true });
  };
  F.setPickTag = function (tag) {
    F._pickTag = tag || 'all';
    var chips = C.$('fPickChips');
    if (chips) {
      var btns = chips.querySelectorAll('.chip');
      for (var i = 0; i < btns.length; i++) btns[i].classList.toggle('active', btns[i].getAttribute('data-tag') === F._pickTag);
    }
    F.filterPick(F._pickQ || '');
  };
  F.filterPick = function (q) {
    q = String(q || '').trim().toLowerCase();
    F._pickQ = q;
    var box = C.$('fPickList'); if (!box) return;
    var tag = F._pickTag || 'all', shown = 0;
    var items = box.querySelectorAll('.link-pick-item');
    for (var i = 0; i < items.length; i++) {
      var ok = (tag === 'all' || items[i].getAttribute('data-tag') === tag) &&
        (!q || (items[i].getAttribute('data-search') || '').indexOf(q) >= 0);
      items[i].style.display = ok ? '' : 'none';
      if (ok) shown++;
    }
    var empty = C.$('fPickEmpty');
    if (empty) empty.style.display = shown ? 'none' : '';
  };
  F.linkEvent = async function (fid, eid) {
    try {
      if (!C.auth.isOfficer()) { C.toast('일정 연결은 임원 이상만 할 수 있습니다.', 'info'); return; }
      var e = (C.data.together_fellowship || {})[fid], ev = (C.data.together_events || {})[eid];
      if (!e || !ev) throw new Error('연결할 기록을 찾을 수 없습니다.');
      if (F.linkedEvent(Object.assign({ id: fid }, e))) throw new Error('이미 일정과 연결되어 있습니다.');
      var other = (C.events && C.events.linkedFellowship) ? C.events.linkedFellowship(Object.assign({ id: eid }, ev)) : null;
      if (other || F.fellowshipRefExists(ev.fellowshipId)) throw new Error('이미 다른 교제록과 연결된 일정입니다.');
      var linkP = {}; linkP[fid + '/eventId'] = eid;
      await C.db.patch('together_fellowship', linkP);
      await F.writeEventFellowship(eid, fid);
      C.closeModal();
      C.toast('일정과 연결되었습니다.', 'success');
      F.renderCurrent();
    } catch (err) { if (!err.code) C.toast(err.message || '오류', 'error'); }
  };
  /* 1225-88: 연결된 일정카드로 바로 넘기지 않고 한 번 더 확인한다 — 취소하면 현재 교제록 화면 그대로, 이동하면 해당 일정 카드로 */
  F._goLinkedEvent = function (eventId) {
    if (!eventId) return;
    if (C.events && C.events.openFromHome) C.events.openFromHome(eventId);
    else { C.ui.fellowshipType = 'events'; if (C.saveRoute) C.saveRoute(); F.render(C.$('app')); }
  };
  F.openEvent = function (id) {
    var e = (C.data.together_fellowship || {})[id];
    if (!e) { C.toast('교제록을 찾을 수 없습니다.', 'error'); return; }
    var linked = F.linkedEvent(Object.assign({ id: id }, e));
    if (linked) {
      F._pendingOpenEventId = linked.id;
      var evTitle = F.eventDisplayTitle ? F.eventDisplayTitle(linked) : (linked.title || '');
      var evDate = C.isYmd(linked.start) ? C.fmtDay(linked.start) : (linked.start || '');
      C.modal('📅 일정카드로 이동',
        '<p class="confirm-msg">연결된 일정카드로 이동할까요?</p>' +
        '<div class="f-open-ev-info"><div class="f-open-ev-title" id="fOpenEvTitle">' + C.esc(evTitle) + '</div>' +
        '<div class="f-open-ev-date" id="fOpenEvDate">' + C.esc(evDate) + '</div></div>' +
        '<div class="modal-actions"><button type="button" class="btn ghost" id="fOpenEventCancel" onclick="TG.closeModal()">취소</button>' +
        '<button type="button" class="btn primary" id="fOpenEventGo">이동</button></div>');
      var goBtn = C.$('fOpenEventGo');
      if (goBtn) goBtn.onclick = function () {
        var eid = F._pendingOpenEventId; F._pendingOpenEventId = '';
        C.closeModal();
        F._goLinkedEvent(eid);
      };
      var cancelBtn = C.$('fOpenEventCancel');
      if (cancelBtn) cancelBtn.onclick = function () { F._pendingOpenEventId = ''; C.closeModal(); };
      return;
    }
    if (!C.auth.isOfficer()) { C.toast('일정 등록은 임원 이상만 할 수 있습니다.', 'info'); return; }
    if (!C.events || !C.events.openForm) { C.toast('일정 모듈을 불러오지 못했습니다.', 'error'); return; }
    C.events.openForm(null, { title: e.title || '', start: e.date || '', end: '', place: e.place || '', note: C.rich.toText(e.body || ''), fellowshipId: id });
  };
  /* 일정 카드에서 연결 교제록으로 이동: 해당 종류 탭 + 카드 펼침 (필터에 가려지면 필터 초기화) */
  F.goToCard = function (id) {
    var e = (C.data.together_fellowship || {})[id];
    if (!e || ['dept', 'officer', 'visit'].indexOf(e.type) < 0) return false;
    var type = e.type;
    F.open[id] = true;
    if (!F.filtered(type).some(function (x) { return x.id === id; })) F.state[type] = { q: '', from: '', to: '', kind: '' };
    if (C.ui.tab !== 'fellowship' && C.app && C.app.go) {
      C.ui.fellowshipType = type;
      if (C.saveRoute) C.saveRoute();
      C.app.go('fellowship');
    } else F.setType(type);
    try {
      var card = (typeof document !== 'undefined' && document.querySelector)
        ? document.querySelector('.fcard[data-id="' + String(id).replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"]') : null;
      if (card && card.scrollIntoView) card.scrollIntoView({ behavior: 'smooth', block: 'center' });
      /* 1225-91: 공유 딥링크로 들어온 카드를 잠깐 강조 (일정카드 ev-flash 와 같은 톤) */
      if (card && card.classList) {
        card.classList.remove('fcard-flash'); void card.offsetWidth; card.classList.add('fcard-flash');
        setTimeout(function () { try { card.classList.remove('fcard-flash'); } catch (e) {} }, 1900);
      }
    } catch (err) {}
    return true;
  };

  F.render = function (root) {
    if (!root) return;
    var cur = C.ui.fellowshipType;
    var type = F.isType(cur) ? cur : 'events';
    /* 1225-49: 일정 바로 옆에 월간교제록 → 5개 서브탭(모바일에서는 아이콘을 숨겨 컴팩트) */
    var seg = '<div class="seg f-seg f-seg5">' + F.ORDER.map(function (t) {
      var info = F.TYPES[t];
      return '<button class="seg-btn' + (type === t ? ' active' : '') + '" data-ft="' + t + '" onclick="TG.fellowship.setType(\'' + t + '\')"><span class="seg-ico" aria-hidden="true">' + info.icon + '</span><span class="seg-tx">' + info.label + '</span></button>';
    }).join('') + '</div>';
    /* 1225-82: 월간교제록을 편집 중이면 데이터가 바뀌어 다시 그려질 때도 타이핑 중인 입력값을 지킨다 */
    var liveM = null;
    if (type === 'monthly' && F.monthlyEdit && F.monthlyEdit.ym === F.monthlyYmGet()) {
      if (typeof document !== 'undefined' && C.$('fmSheet') && C.$('fmPrevDept')) { liveM = F._fmSnapshot(); F.monthlyEdit.live = liveM; }
      else if (F.monthlyEdit.live) liveM = F.monthlyEdit.live;
    }
    var body = type === 'events' ? ((C.events && C.events.viewHtml) ? C.events.viewHtml() : '<div class="empty">일정 모듈을 불러오지 못했습니다.</div>')
      : (type === 'monthly' ? F.monthlyHtml() : F.sectionHtml(type));
    root.innerHTML = '<div class="page">' + seg + body + '</div>';
    if (type === 'monthly') { F.fmInitSheet(); if (liveM) F._fmRestoreSnapshot(liveM); }
    else if (type === 'dept' && window.TGPoster && TGPoster.fitStatic) TGPoster.fitStatic(root);
    if (C.editGuard) { try { C.editGuard.scan(root); } catch (e0) {} }
  };

  F.sectionHtml = function (type) {
    var t = F.TYPES[type] || F.TYPES.officer;
    var st = F.state[type] || (F.state[type] = { q: '', from: '', to: '' });
    var can = C.auth.isOfficer();
    var list = F.filtered(type);
    return '<div class="card f-section" data-ftype="' + type + '">' +
      '<div class="card-head"><div><div class="card-title">' + t.icon + ' ' + t.label + '</div><div class="card-sub">' + t.sub + ' · ' + list.length + '건</div></div>' +
      /* 1225-63: 일정 연동 없이는 새 교제록을 쓸 수 없으므로 「➕ 새 기록」 버튼 제거 — 「📅 달력 일정 불러오기」로만 작성 */
      (can ? '' : '<span class="muted small">🔒 열람 전용</span>') +
      '</div>' +
      '<div class="f-tools">' +
      '<input class="input f-search" id="fQ_' + type + '" type="search" placeholder="🔍 제목·참여자·장소·내용 검색" value="' + C.esc(st.q) + '" oninput="TG.fellowship.setQuery(\'' + type + '\',this.value)">' +
      /* 1225-58: 기존 달력 일정 중 아직 교제록과 연결되지 않은 것을 중복 없이 1회 동기화 */
      /* 1225-59: 탭별 선택 모달 — 현재 탭 분류의 미연결 일정 중 사용자가 체크한 것만 불러온다 */
      (can ? '<button type="button" class="btn ghost small f-sync-btn" id="fSync_' + type + '" onclick="TG.fellowship.openSyncPicker(\'' + type + '\')">📅 달력 일정 불러오기</button>' : '') +
      /* 1225-54: 임원교제 태그(종류) 이름·색상 직접 설정 — 오너·관리자·임원만 */
      (type === 'officer' && can ? '<button type="button" class="btn ghost small f-offtypes-btn" id="fOffTypesBtn" onclick="TG.fellowship.openOfficerTypes()">⚙ 종류 설정</button>' : '') +
      '</div>' +
      (type === 'officer' ? F.officerFilterHtml() : '') +
      '<div class="f-list" id="fList_' + type + '">' + F.listHtml(type) + '</div>' +
      '</div>';
  };

  /* 1225-53 → 1225-54: 임원교제 분류 필터 칩 — 전체 | 설정된 태그들(색상 점·건수) */
  F.officerFilterHtml = function () {
    var st = F.state.officer || {};
    var cur = F.OFFICER_TYPES.indexOf(st.kind) >= 0 ? st.kind : '';
    var c = F.officerCounts();
    var list = F.officerTypes();
    function chip(kind, label, n, color) {
      var on = cur === kind;
      var stl = color ? ' style="--offdot:' + C.esc(color) + ';--offbg:' + C.esc(F.officerTint(color)) + '"' : '';
      return '<button type="button" class="chip f-offfilter' + (on ? ' active' : '') + '" data-okind="' + C.esc(kind) + '"' + stl + ' aria-pressed="' + (on ? 'true' : 'false') + '" onclick="TG.fellowship.setOfficerKind(this.getAttribute(\'data-okind\'))">' +
        (color ? '<i class="off-dot" style="background:' + C.esc(color) + '" aria-hidden="true"></i>' : '') +
        C.esc(label) + ' <span class="f-offcnt">' + n + '</span></button>';
    }
    return '<div class="chip-row f-offfilters" id="fOffKinds" role="group" aria-label="임원교제 분류">' +
      chip('', '전체', c.total) +
      list.map(function (t) { return chip(t.name, t.name, c.byType[t.name] || 0, t.color); }).join('') + '</div>';
  };
  F.setOfficerKind = function (kind) {
    var st = F.state.officer || (F.state.officer = { q: '', from: '', to: '', kind: '' });
    st.kind = F.OFFICER_TYPES.indexOf(kind) >= 0 ? kind : '';
    var box = C.$('fOffKinds');
    if (box) {
      Array.prototype.forEach.call(box.querySelectorAll('.f-offfilter'), function (b) {
        var on = (b.getAttribute('data-okind') || '') === st.kind;
        b.classList.toggle('active', on);
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
    }
    F.refreshList('officer');
  };

  /* ---------------- 1225-54: 임원교제 태그(종류) 설정 모달 — 이름·색상 직접 설정 ----------------
     모달에서 편집한 초안(F._offDraft)은 「저장」을 눌러야 together_meta/officer_types 에 저장된다.
     이름을 바꾸거나 삭제한 태그를 쓰던 기존 기록은 저장 시 officerTypeId·officerType 을 함께 보정한다. */
  F._offDraft = null;
  F._offDraftId = function (list) {
    var has = {}; (list || []).forEach(function (t) { has[t.id] = 1; });
    var id;
    do { id = 'ot' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5); } while (has[id]);
    return id;
  };
  F.officerTypeSwatchesHtml = function (i, cur) {
    return F.OFFICER_COLOR_PRESETS.map(function (p) {
      var on = String(p.color).toLowerCase() === String(cur || '').toLowerCase();
      return '<button type="button" class="ev-swatch off-swatch' + (on ? ' on' : '') + '" data-i="' + i + '" data-color="' + p.color + '" style="background:' + p.color + '" title="' + p.label + '" aria-label="' + p.label + '" aria-pressed="' + on + '" onclick="TG.fellowship.setOfficerTypeDraftColor(' + i + ',\'' + p.color + '\')"></button>';
    }).join('');
  };
  F.officerTypesBodyHtml = function () {
    var list = F._offDraft || [];
    var rows = list.map(function (t, i) {
      var col = ofHex(t.color) || '#475569';
      return '<div class="ev-type-row off-type-row" data-oid="' + C.esc(t.id) + '">' +
        '<div class="ev-type-top">' +
        '<i class="ev-dot lg off-type-dot" id="offTypeDot_' + i + '" style="background:' + C.esc(col) + '" aria-hidden="true"></i>' +
        '<input class="input ev-type-name off-type-name" id="offTypeName_' + i + '" type="text" maxlength="16" value="' + C.esc(t.name) + '" placeholder="태그 이름" aria-label="임원교제 태그 이름" oninput="TG.fellowship.setOfficerTypeDraftName(' + i + ',this.value)">' +
        '<input class="off-colorinp" id="offTypeColor_' + i + '" type="color" value="' + C.esc(col) + '" aria-label="태그 색상" title="직접 고르기" oninput="TG.fellowship.setOfficerTypeDraftColor(' + i + ',this.value)">' +
        '<button type="button" class="mini-btn danger ev-type-del off-type-del" id="offTypeDel_' + i + '" onclick="TG.fellowship.deleteOfficerTypeDraft(' + i + ')">🗑 삭제</button>' +
        '</div>' +
        '<div class="ev-swatches off-swatches" id="offTypeSw_' + i + '">' + F.officerTypeSwatchesHtml(i, col) + '</div>' +
        '</div>';
    }).join('');
    var add = '<div class="ev-type-add">' +
      '<button type="button" class="btn small primary off-type-addbtn" id="offTypeAddBtn" onclick="TG.fellowship.addOfficerTypeDraft()">＋ 태그 추가</button>' +
      '</div>';
    return '<div class="foot-note ev-types-note">태그 이름과 색을 바꾸거나 태그를 추가·삭제할 수 있습니다. 이름을 바꾸면 기존 임원교제 기록도 새 이름으로 함께 표시돼요. 삭제한 태그의 기록은 첫 번째(기본) 태그로 안전하게 표시됩니다.</div>' +
      rows + add +
      '<div class="off-types-foot"><button type="button" class="btn primary off-types-save" id="offTypesSave" onclick="TG.fellowship.saveOfficerTypes()">저장</button>' +
      '<button type="button" class="btn ghost" onclick="TG.closeModal()">취소</button></div>';
  };
  F.refreshOfficerTypesBody = function () { var b = C.$('offTypesBody'); if (b) b.innerHTML = F.officerTypesBodyHtml(); };
  F.setOfficerTypeDraftName = function (i, v) {
    if (F._offDraft && F._offDraft[i]) F._offDraft[i].name = String(v == null ? '' : v);
  };
  F.setOfficerTypeDraftColor = function (i, v) {
    if (!F._offDraft || !F._offDraft[i]) return;
    var col = ofHex(v); if (!col) return;
    F._offDraft[i].color = col;
    var dot = C.$('offTypeDot_' + i); if (dot && dot.style) dot.style.background = col;
    var ci = C.$('offTypeColor_' + i); if (ci && String(ci.value).toLowerCase() !== col.toLowerCase()) ci.value = col;
    var sw = C.$('offTypeSw_' + i);
    if (sw) Array.prototype.forEach.call(sw.querySelectorAll('.off-swatch'), function (b) {
      var on = String(b.getAttribute('data-color')).toLowerCase() === col.toLowerCase();
      b.classList.toggle('on', on); b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  };
  F.addOfficerTypeDraft = function () {
    if (!F._offDraft) F._offDraft = F.officerTypes().map(function (t) { return { id: t.id, name: t.name, color: t.color }; });
    var used = {}; F._offDraft.forEach(function (t) { used[String(t.color).toLowerCase()] = 1; });
    var pick = F.OFFICER_COLOR_PRESETS.filter(function (p) { return !used[p.color]; })[0] || F.OFFICER_COLOR_PRESETS[F._offDraft.length % F.OFFICER_COLOR_PRESETS.length];
    F._offDraft.push({ id: F._offDraftId(F._offDraft), name: '', color: pick.color });
    F.refreshOfficerTypesBody();
    var ni = C.$('offTypeName_' + (F._offDraft.length - 1)); if (ni && ni.focus) { try { ni.focus(); } catch (e) {} }
  };
  F.deleteOfficerTypeDraft = function (i) {
    if (!F._offDraft || !F._offDraft[i]) return;
    if (F._offDraft.length <= 1) { C.toast('태그가 하나는 남아 있어야 합니다.', 'info'); return; }
    F._offDraft.splice(i, 1);
    F.refreshOfficerTypesBody();
  };
  F.openOfficerTypes = function () {
    if (!C.auth.isOfficer()) { C.toast('임원교제 태그 설정은 임원 이상만 할 수 있습니다.', 'info'); return; }
    F._offDraft = F.officerTypes().map(function (t) { return { id: t.id, name: t.name, color: t.color }; });
    C.modal('⚙️ 임원교제 태그 설정', '<div id="offTypesBody">' + F.officerTypesBodyHtml() + '</div>', { wide: true, id: 'offTypesModal' });
  };
  F.saveOfficerTypes = async function () {
    if (!C.auth.isOfficer()) { C.toast('임원교제 태그 설정은 임원 이상만 할 수 있습니다.', 'info'); return false; }
    var draft = F._offDraft || [];
    var clean = [], seen = {};
    for (var i = 0; i < draft.length; i++) {
      var id = String(draft[i].id || '').trim();
      var name = String(draft[i].name || '').trim();
      var color = ofHex(draft[i].color) || '#475569';
      if (!name) { C.toast('태그 이름을 입력하세요.', 'info'); F.refreshOfficerTypesBody(); return false; }
      if (seen[name]) { C.toast('같은 이름의 태그가 이미 있습니다.', 'info'); F.refreshOfficerTypesBody(); return false; }
      seen[name] = 1;
      clean.push({ id: id || F._offDraftId(clean), name: name, color: color });
    }
    if (!clean.length) { C.toast('태그가 하나는 남아 있어야 합니다.', 'info'); return false; }
    /* 저장 전(옛 설정) 기준으로 기록을 분류 → 이름이 바뀐 태그·삭제된 태그의 기록을 함께 보정 */
    var patches = {};
    F.entries('officer').forEach(function (e) {
      var oldId = F.officerTypeIdOf(e);
      var target = null;
      for (var k = 0; k < clean.length; k++) if (clean[k].id === oldId) { target = clean[k]; break; }
      if (!target) target = clean[0];
      /* 1225-55 긴급: Firebase RTDB PATCH는 얕게(shallow) 덮어쓴다 → 중첩 객체 { id: { field } } 대신
         'id/필드' 평탄한 multi-path 키만 보낸다(기존 필드 type·date·title·body·people·photos·createdAt 보존). */
      if (String(e.officerTypeId || '') !== target.id) patches[e.id + '/officerTypeId'] = target.id;
      if (String(e.officerType || '') !== target.name) patches[e.id + '/officerType'] = target.name;
    });
    var btn = C.$('offTypesSave'); if (btn) btn.disabled = true;
    try {
      await C.db.set(F.OFFICER_TYPES_PATH, clean);
      if (Object.keys(patches).length) await C.db.patch('together_fellowship', patches);
      F._offDraft = null;
      if (C.closeModal) C.closeModal();
      if (F.state.officer && F.OFFICER_TYPES.indexOf(F.state.officer.kind) < 0) F.state.officer.kind = '';
      C.toast('임원교제 태그를 저장했습니다.', 'success');
      F.renderCurrent();
      return true;
    } catch (err) {
      if (btn) btn.disabled = false;
      if (!err || !err.code) C.toast((err && err.message) || '저장하지 못했습니다.', 'error');
      return false;
    }
  };

  /* 1225-75: 교제록 카드 수정하기 버튼 줄 바로 아래 — 최종 수정자·시각 한 줄 (없으면 작성자·작성 시각) */
  F.lastEditHtml = function (e) {
    if (!e) return '';
    var edited = !!e.updatedAt;
    var who = edited ? (e.updatedBy || e.author || '') : (e.author || '');
    var ts = Number(edited ? e.updatedAt : (e.createdAt || 0));
    if (!who && !ts) return '';
    var txt = (edited ? '최종 수정: ' : '작성: ') + String(who || '') + (ts ? (who ? ' · ' : '') + C.tsFmt(ts) : '');
    return '<div class="fcard-last-edit" id="fLastEdit_' + C.esc(e.id || '') + '">' + C.esc(txt) + '</div>';
  };
  /* 1225-91: 교제록 카드 공유 버튼 HTML */
  F.shareBtnHtml = function (e) {
    if (!e || !e.id) return '';
    return '<button type="button" class="mini-btn f-share-btn" id="fShare_' + C.esc(e.id) + '" aria-label="교제록 공유" onclick="event.stopPropagation();TG.fellowship.shareRecord(\'' + F.jsq(e.id) + '\')">🔗 공유</button>';
  };
  /* 1225-50: 펼친 부서 교제록 카드 — 중복 텍스트 대신 완성된 포스터 미리보기만 + 한 줄 아이콘(일정·이미지 저장·수정·삭제) */
  F.deptCardDetailHtml = function (e, opt) {
    var poster = (window.TGPoster && TGPoster.staticPvHtml) ? TGPoster.staticPvHtml(F.posterEntry('dept', e, null)) : '';
    var evBtn = F.eventBtnHtml(e, opt && opt.officer, true);
    var imgBtn = '<button type="button" class="mini-btn fp-card-img" id="fPosterImg_' + C.esc(e.id) + '" title="포스터 이미지로 저장" onclick="TG.fellowship.saveCardPoster(\'' + F.jsq(e.id) + '\',this)">🖼 저장</button>';
    var editBtn = (opt && opt.canEdit)
      ? '<button type="button" class="mini-btn" id="fEditDept_' + C.esc(e.id) + '" data-eg-ref="fellowship:' + C.esc(e.id) + '" data-eg-label="수정하기" onclick="TG.fellowship.startEdit(\'dept\',\'' + F.jsq(e.id) + '\')">수정하기</button>' +
        '<button type="button" class="mini-btn danger" title="삭제" aria-label="삭제" onclick="TG.fellowship.confirmDelete(\'dept\',\'' + C.esc(e.id) + '\')">🗑</button>'
      : '';
    /* 1225-91: 🔗 공유 — 열람 가능한 사람이면 누구나 (수정 권한 없어도 사용 · DB 쓰기 0건) */
    var shareBtn = F.shareBtnHtml(e);
    return '<div class="fcard-poster" id="fCardPoster_' + C.esc(e.id) + '">' + poster + '</div>' +
      '<div class="fcard-acts-single"><span class="entry-acts">' + shareBtn + evBtn + imgBtn + editBtn + '</span></div>' +
      F.lastEditHtml(e);
  };
  /* 카드 포스터 이미지로 저장 — html2canvas 는 TGPoster.saveImage 가 필요할 때 동적으로 불러온다 */
  F.saveCardPoster = function (id, btn) {
    if (!window.TGPoster || !TGPoster.saveImage) { C.toast('포스터 기능을 불러오지 못했습니다.', 'error'); return; }
    var card = document.querySelector ? document.querySelector('.fcard[data-id="' + String(id).replace(/"/g, '\\"') + '"]') : null;
    var pv = card ? card.querySelector('.fp-pv-static') : null;
    if (!pv) { C.toast('포스터를 찾을 수 없습니다.', 'error'); return; }
    var e = (C.data.together_fellowship || {})[id] || {};
    var fname = '교제록_' + (C.isYmd(e.date) ? e.date : 'poster') + '.png';
    var old = btn ? btn.textContent : '';
    if (btn) { btn.disabled = true; btn.textContent = '저장 중…'; }
    TGPoster.saveImage(pv, fname).then(function (msg) {
      if (msg) C.toast(msg, 'success');
    }, function () {
      C.toast('이미지를 만들지 못했어요. 화면을 캡처해 저장해 주세요.', 'error');
    }).then(function () { if (btn) { btn.disabled = false; btn.textContent = old; } });
  };
  F.listHtml = function (type) {
    var t = F.TYPES[type] || F.TYPES.officer;
    var list = F.filtered(type);
    if (!list.length) {
      var st = F.state[type] || {};
      var isFiltered = !!(st.q || (type === 'officer' && st.kind));
      /* 1225-63: 빈 목록에서도 새 기록 작성 버튼 없이 「📅 달력 일정 불러오기」만 남긴다 */
      var emptySync = (!isFiltered && C.auth.isOfficer())
        ? '<div class="f-empty-act"><button type="button" class="btn primary small f-sync-btn" id="fSyncEmpty_' + type + '" onclick="TG.fellowship.openSyncPicker(\'' + type + '\')">📅 달력 일정 불러오기</button></div>' : '';
      return '<div class="empty f-empty">' + (isFiltered ? '검색·분류 조건에 맞는 기록이 없습니다.' : '아직 기록이 없습니다. 달력 일정을 불러와 교제록을 시작해 보세요.') + emptySync + '</div>';
    }
    var me = C.auth.me();
    var officer = C.auth.isOfficer();
    /* 1225-62: 교제록 순번 표기 통일 — 부서교제·임원교제·심방교제 모두 「1번, 2번…」 배지
       · 부서교제: 올린 순서(orderMap) · 임원교제: 태그별 날짜순(officerNumberMap)
       · 심방교제: 날짜순(visitNumberMap — 📋 복사 밴드의 한글 서수 「첫번째 심방」과 같은 번호) */
    var orderMap = type === 'dept' ? F.orderMap('dept') : null;
    var offMap = type === 'officer' ? F.officerNumberMap() : null;
    var visitMap = type === 'visit' ? F.visitNumberMap() : null;
    return list.map(function (e) {
      var canEdit = officer || (me && e.authorKey === me.key);
      var evBtn = F.eventBtnHtml(e, officer);
      /* 1225-53: 참석자 이름을 표준 표시 이름(형제 b / 자매 s)으로 합치고 중복을 제거한다 */
      var people = F.dedupePeople(e.people || []);
      var open = !!F.open[e.id];
      var xmeta = F.cardXmeta(e);
      var cap = String(e.cap || '').trim();
      /* 1225-58: 연결된 일정이 있으면 카드에도 「📅 일정 연동」 배지(탭 → 해당 일정 카드로 이동) */
      var linkedEv = F.linkedEvent(e);
      var linkBadge = linkedEv ? '<span class="f-linked-badge" role="button" tabindex="0" title="' + C.esc('연결된 일정: ' + F.eventLabel(linkedEv)) + '" onclick="event.stopPropagation();TG.fellowship.openEvent(\'' + F.jsq(e.id) + '\')">📅 일정 연동</span>' : '';
      var detail;
      if (type === 'dept') detail = F.deptCardDetailHtml(e, { canEdit: canEdit, officer: officer });
      else detail = '<div class="fcard-meta">' + (people.length ? '👤 ' + people.map(function (p) { return '<span class="person-chip' + F.personCls(p) + '">' + C.esc(memberDisplay(p)) + '</span>'; }).join(' ') + ' <span class="fp-xcount">총 ' + people.length + '명</span>' : '') + (e.place ? ' <span class="muted">📍 ' + C.esc(e.place) + '</span>' : '') + '</div>' +
        /* 1225-48/49: 포스터에서 적은 교제 유형·강사·말씀 주제·사진 설명·기도 부탁 (제목과 같은 문구는 빼서 중복 없이) */
        (xmeta ? '<div class="fp-xmeta">' + C.esc(xmeta) + '</div>' : '') +
        (cap ? '<div class="fp-xcap">📷 ' + C.esc(cap) + '</div>' : '') +
        /* 1225-92: 본문에 서식(굵게·형광·글자색·목록·체크박스)이 있으면 안전한 HTML 로, 평문이면 그대로(pre-wrap) */
        (function () {
          var raw = String(e.body || ''), rich = C.rich.isRich(raw);
          if (!raw || (!rich && !raw.trim())) return '';
          return '<div class="fcard-body' + (rich ? ' rt-rich' : '') + '">' + C.rich.html(raw) + '</div>';
        })() +
        F.entryPrayHtml(e) +
        F.cardPhotosHtml(e) +
        '<div class="fcard-foot-row"><span class="fcard-foot">' + C.esc(e.author || '') + '</span>' +
        /* 1225-53: 포스터 기능은 부서교제록에만 — 임원교제·심방교제 카드에는 포스터 버튼이 없다 */
        '<span class="entry-acts">' +
        /* 1225-54: 심방교제 — 밴드 붙여넣기용으로 정리한 글을 한 번에 복사 */
        (type === 'visit' ? '<button type="button" class="mini-btn f-visit-copy" id="fVisitCopy_' + C.esc(e.id) + '" title="밴드에 붙여넣을 심방 기록 복사" onclick="TG.fellowship.copyVisit(\'' + C.esc(e.id) + '\')">📋 복사</button>' : '') +
        /* 1225-91: 🔗 공유 — 열람 가능한 사람이면 누구나 (수정 권한 없어도 사용 · DB 쓰기 0건) */
        F.shareBtnHtml(e) +
        evBtn + (canEdit ? '<button type="button" class="mini-btn" id="fEdit_' + C.esc(e.id) + '" data-eg-ref="fellowship:' + C.esc(e.id) + '" data-eg-label="수정하기" onclick="TG.fellowship.startEdit(\'' + type + '\',\'' + F.jsq(e.id) + '\')">수정하기</button><button type="button" class="mini-btn danger" onclick="TG.fellowship.confirmDelete(\'' + type + '\',\'' + C.esc(e.id) + '\')">🗑</button>' : '') +
        '</span>' +
        '</div>' +
        F.lastEditHtml(e);
      /* 1225-54: 임원교제 카드 — 설정한 태그 색으로 왼쪽 컬러 띠·제목 앞 점을 칠한다 */
      var offRec = type === 'officer' ? F.officerTypeRecord(e) : null;
      var titleHtml;
      /* 1225-63: 순번 배지 위치를 부서교제와 동일하게 제목 맨 앞으로 통일([1번] 제목) · 배지는 카드 태그색과 같은 톤 */
      if (type === 'officer') titleHtml = '<span class="entry-no off-no" id="fOffNo_' + C.esc(e.id) + '">' + (offMap[e.id] || 1) + '번</span> ' + '<i class="off-dot" style="background:' + C.esc(offRec.color) + '" aria-hidden="true"></i>' + C.esc(offRec.name);
      else if (type === 'visit') titleHtml = (visitMap && visitMap[e.id] ? '<span class="entry-no" id="fVisitNo_' + C.esc(e.id) + '">' + visitMap[e.id] + '번</span> ' : '') + C.esc(F.recordDisplayTitle(e));
      else titleHtml = ((orderMap && orderMap[e.id] ? '<span class="entry-no">' + orderMap[e.id] + '번</span> ' : '') + C.esc(F.recordDisplayTitle(e)));
      var noStyle = offRec ? ('--offdot:' + offRec.color + ';--no-fg:' + offRec.color + ';--no-bg:' + F.officerTint(offRec.color) + ';--no-bd:' + F.officerTint(offRec.color, 0.55) + ';border-left-color:' + offRec.color) : '';
      return '<div class="card fcard ' + (open ? 'open' : 'collapsed') + ' fcard-' + type + (offRec ? ' fcard-officer' : '') + '"' + (offRec ? ' style="' + C.esc(noStyle) + '"' : '') + ' data-id="' + C.esc(e.id) + '">' +
        '<button type="button" class="fcard-sum" aria-expanded="' + (open ? 'true' : 'false') + '" onclick="TG.fellowship.toggleCard(this)">' +
        '<span class="fcard-sum-main"><span class="fcard-title">' + titleHtml + '</span>' +
        '<span class="fcard-sumline"><span class="tag t-' + type + '">' + t.tag + '</span><span class="fcard-date">' + C.fmtDay(e.date) + '</span>' + (e.author ? '<span class="fcard-author' + F.personCls(e.author) + '">· ' + C.esc(e.author) + '</span>' : '') + linkBadge + '</span></span>' +
        '<span class="fcard-chev" aria-hidden="true">' + (open ? '▴' : '▾') + '</span>' +
        '</button>' +
        '<div class="fcard-detail"' + (open ? '' : ' hidden') + '>' + detail + '</div>' +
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
      if (isOpen) { detail.classList.remove('fcard-anim'); void detail.offsetWidth; detail.classList.add('fcard-anim'); if (window.TGPoster && TGPoster.fitStatic) TGPoster.fitStatic(card); }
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
    if (box) { box.innerHTML = F.listHtml(type); if (type === 'dept' && window.TGPoster && TGPoster.fitStatic) TGPoster.fitStatic(box); if (C.editGuard) { try { C.editGuard.scan(box); } catch (e0) {} } }
    // 헤더 건수 갱신
    var sec = box ? box.closest('.f-section') : null;
    if (sec) { var sub = sec.querySelector('.card-sub'); if (sub) { var t = F.TYPES[type]; sub.textContent = t.sub + ' · ' + F.filtered(type).length + '건'; } }
  };
  F.setQuery = function (type, v) {
    F.state[type].q = v;
    F.refreshList(type);
    /* 1225-53: 임원교제는 검색어에 따라 분류 필터 건수도 갱신 */
    if (type === 'officer') { var kb = C.$('fOffKinds'); if (kb) kb.outerHTML = F.officerFilterHtml(); }
  };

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
  /* 1225-53: 이름 표준화 — 등록 부서원이면 표시 이름(형제 b / 자매 s), 아니면 입력 그대로.
     임원 계정 이름(접미사 없음)과 저장된 people(접미사 있음)을 같은 모양으로 맞춰 중복 이름이 생기지 않게 한다. */
  F.canonName = function (n) { return memberDisplay(String(n == null ? '' : n).trim()); };
  F.dedupePeople = function (arr) {
    var out = [], seen = {};
    (Array.isArray(arr) ? arr : []).forEach(function (n) {
      var c = F.canonName(n);
      if (!c || seen[c]) return; seen[c] = 1; out.push(c);
    });
    return out;
  };
  F.officerPool = function () {
    var users = C.data.together_users || {}, list = [], seen = {};
    for (var k in users) {
      var u = users[k]; if (!u || u.deletedAt || u.status === 'pending' || u.status === 'rejected') continue;
      if (u.role !== 'owner' && u.role !== 'admin' && u.role !== 'officer') continue;
      var nm = memberDisplay(u.name || u.id || ''); if (!nm || seen[nm]) continue;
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
  /* 1225-50: 같은 날짜 출석부에서 참석(출석·지각)한 부서원 이름 — 결석·미체크 제외.
     together_attendance/<YYYY-MM-DD>/<session>/<memberId> = true|'present'|'late'|'absent' (세션: wed/sat/sun)
     그 날짜의 요일 기본 모임(수·토·일)에 기록이 있으면 그 세션을, 없으면 체크가 있는 세션을 모두 본다. */
  F.attendanceFor = function (date) {
    var out = { date: C.isYmd(date) ? date : '', names: [], hasMarks: false };
    if (!C.isYmd(date)) return out;
    var att = (C.data && C.data.together_attendance) || {};
    var day = att[date];
    if (!day || typeof day !== 'object') return out;
    var A = C.attendance;
    var sessKeys = (A && A.SESSIONS) ? A.SESSIONS.map(function (s) { return s.k; }) : ['wed', 'sat', 'sun'];
    function marked(k) {
      if (A && A.hasMarks) return A.hasMarks(date, k);
      var rec = day[k]; if (!rec || typeof rec !== 'object') return false;
      for (var id in rec) { var v = rec[id]; if (v === true || v === 'present' || v === 'late' || v === 'absent') return true; }
      return false;
    }
    var def = (A && A.defaultSessionFor) ? A.defaultSessionFor(date) : null;
    var use = [];
    if (def && marked(def)) use = [def];
    else sessKeys.forEach(function (k) { if (marked(k)) use.push(k); });
    if (!use.length) return out;
    out.hasMarks = true;
    var picked = {};
    use.forEach(function (k) {
      var rec = day[k] || {};
      for (var id in rec) {
        if (id === '_reasons') continue;
        var v = rec[id];
        /* 출석(true·'present')와 지각은 참석으로 본다 — 결석('absent')·미체크(null)는 제외 */
        if (v === true || v === 'present' || v === 'late') picked[id] = true;
      }
    });
    var mems = (A && A.members) ? A.members(true) : [];
    if (!mems.length) {
      var src = C.data.together_members || {};
      for (var mk in src) if (src[mk]) mems.push(Object.assign({ id: mk }, src[mk]));
    }
    mems.forEach(function (m) {
      if (!picked[m.id]) return;
      var dn = (A && A.displayName) ? A.displayName(m) : (m.name || '');
      dn = String(dn || '').trim();
      if (dn && out.names.indexOf(dn) < 0) out.names.push(dn);
    });
    return out;
  };

  /* 교제록 폼의 일정 연결: 등록된 일정 선택 또는 (새 등록일 때) 일정도 함께 등록 */
  F.alsoEventHtml = function (showAlso, draft) {
    var types = (C.events && C.events.types) ? C.events.types() : [];
    var opts = types.length
      ? types.map(function (t) { return '<option value="' + C.esc(t.id) + '"' + (draft && draft.eventTypeId === t.id ? ' selected' : '') + '>' + C.esc(t.name) + '</option>'; }).join('')
      : '<option value="">미분류</option>';
    /* 등록된 일정은 태그별로 묶어 보여준다 */
    var unlinked = F.unlinkedEvents();
    var groups = types.map(function (t) { return { id: t.id, name: t.name }; });
    groups.push({ id: '__none', name: '미분류' });
    var evOpts = '<option value="">연결 안 함</option>' + groups.map(function (g) {
      var inGroup = unlinked.filter(function (ev) { return (F.eventTagOf(ev).id || '__none') === g.id; });
      if (!inGroup.length) return '';
      return '<optgroup label="' + C.esc(g.name) + '">' + inGroup.map(function (ev) {
        return '<option value="' + C.esc(ev.id) + '"' + (draft && draft.existingEventId === ev.id ? ' selected' : '') + '>' + C.esc(F.eventLabel(ev)) + '</option>';
      }).join('') + '</optgroup>';
    }).join('');
    return '<label class="cfg-lab">📅 등록된 일정 선택<select class="input" id="fExistingEvent" onchange="TG.fellowship.pickExistingEvent(this.value)">' + evOpts + '</select></label>' +
      (showAlso ? '<div class="form-grid">' +
        '<label class="keep-line"><input type="checkbox" id="fAlsoEvent"' + (draft && draft.alsoEvent && !draft.existingEventId ? ' checked' : '') + ' onchange="TG.fellowship.toggleAlsoEvent(this.checked)"> 일정도 함께 등록</label>' +
        '<label class="cfg-lab">일정 종류<select class="input" id="fEventType"' + (draft && draft.alsoEvent && !draft.existingEventId ? '' : ' disabled') + '>' + opts + '</select></label>' +
        '</div>' : '');
  };
  /* 1225-61: 일정 선택 드롭다운 변경 — '' = 연결 안 함(연동 해제), 일정 id = 연결(교체 포함)
     선택은 폼 상태에만 반영하고 저장할 때 평탄 multi-path PATCH 로 기록한다. */
  F.pickExistingEvent = function (v) {
    v = String(v == null ? '' : v);
    var h = F._linkHandle(); if (!h) return;
    var prev = h.getPending();
    if (!v) {
      var had = !!prev;
      h.setPending(''); h.setPicking(false); h.render();
      if (had) C.toast('저장하면 일정 연동이 해제됩니다.', 'info');
      if (h.kind === 'form') F.saveDraft();
      return;
    }
    var ev = (C.data.together_events || {})[v];
    if (!F.eventLinkValid(ev)) { C.toast('선택한 일정을 찾을 수 없습니다.', 'error'); h.render(); return; }
    var evObj = Object.assign({ id: v }, ev);
    var otherF = (C.events && C.events.linkedFellowship) ? C.events.linkedFellowship(evObj) : null;
    if ((otherF && otherF.id !== h.recordId) || (ev.fellowshipId && ev.fellowshipId !== h.recordId && F.fellowshipRefExists(ev.fellowshipId))) {
      C.toast('이미 다른 교제록과 연결된 일정입니다.', 'error'); h.render(); return;
    }
    var oldEv = prev ? (C.data.together_events || {})[prev] : null;
    h.setPending(v); h.setPicking(false);
    if (h.kind === 'form') {
      var box = C.$('fAlsoEvent'); if (box) box.checked = false;
      var s = C.$('fEventType'); if (s) s.disabled = true;
      /* 1225-94: 심방교제록에서 심방일정을 고르면 그 일정에 체크된 부서원을 「심방 대상자」에 자동 체크 */
      if (F.form && F.form.type === 'visit') {
        var pickedNames = F.visitMemberNamesOf(evObj);
        if (pickedNames.length) {
          F.form.people = F.dedupePeople((F.form.people || []).concat(pickedNames));
          F.renderPeopleBox();
        }
      }
      if (F.form && !F.form.id) {
        /* 1225-58(추가): 새 교제록에서 일정을 고르면 그 일정의 제목+교제내용을 기본값으로 채운다(비어 있거나 직전 자동값일 때만) */
        var type = F.form.type;
        var autoBody = F.autoBodyForEvent(evObj, type);
        var bodyEl = C.$('fBody');
        if (bodyEl) {
          var cur = String(F.bodyVal() || '').trim(), prevAuto = String(F.form.eventAutoBody || '').trim();
          if (!cur || cur === prevAuto) C.rich.setValue(bodyEl, autoBody);
        }
        F.form.eventAutoBody = autoBody;
        if (type !== 'officer') { var tEl = C.$('fTitle'); if (tEl && !String(tEl.value || '').trim()) tEl.value = ev.title || ''; }
        var dEl0 = C.$('fDate'); if (dEl0 && (!String(dEl0.value || '').trim() || dEl0.value === C.today())) dEl0.value = ev.start || '';
        var pEl0 = C.$('fPlace'); if (pEl0 && !String(pEl0.value || '').trim()) pEl0.value = ev.place || '';
        if (type === 'officer') { var ot = F.officerTypeForEvent(evObj); if (ot && F.OFFICER_TYPES.indexOf(ot.name) >= 0) { F.form.officerType = ot.name; if (F.refreshOfficerChips) F.refreshOfficerChips(); } }
      } else if (F.form && F.form.id) {
        /* 1225-61: 교체 — 날짜는 새 일정에 맞추고, 장소는 비어 있거나 옛 일정 장소와 같을 때만 새 장소로. 본문·참석자·사진은 그대로 보존 */
        var dEl = C.$('fDate'); if (dEl && C.isYmd(ev.start)) dEl.value = ev.start;
        var pEl = C.$('fPlace');
        if (pEl) {
          var curP = String(pEl.value || '').trim();
          if (!curP || (oldEv && curP === String(oldEv.place || '').trim())) pEl.value = ev.place || '';
        }
        C.toast('일정이 교체되었습니다. 날짜·장소는 새 일정에 맞췄고 본문·참석자·사진은 그대로예요.', 'success');
      }
    } else if (h.kind === 'poster') {
      /* 1225-61 → 1225-62: 부서교제 포스터 교체 — 날짜는 새 일정에 맞추고, 제목·장소는 저장 시 새 일정에서 자동으로 가져온다(장소 입력칸 없음) */
      var dEl2 = document.getElementById('fpDate');
      if (dEl2 && C.isYmd(ev.start)) {
        dEl2.value = ev.start;
        try { dEl2.dispatchEvent(new Event('input', { bubbles: true })); dEl2.dispatchEvent(new Event('change', { bubbles: true })); } catch (e) {}
      }
      C.toast('일정이 교체되었습니다. 저장하면 새 일정의 제목·장소로 저장돼요. 본문·참석자·사진은 그대로예요.', 'success');
    }
    h.render();
    if (h.kind === 'form') F.saveDraft();
  };
  F.toggleAlsoEvent = function (on) {
    var picked = C.val('fExistingEvent');
    if (picked && on) { var box = C.$('fAlsoEvent'); if (box) box.checked = false; on = false; }
    var s = C.$('fEventType'); if (s) s.disabled = !on;
    F.saveDraft();
  };
  /* 일정에서 넘어온 preset 폼에서 교제록 종류 변경: 입력값·참석자·연결을 유지한 채 폼을 다시 연다 */
  F.setFormType = function (type) {
    if (!F.form || F.form.id || ['dept', 'officer', 'visit'].indexOf(type) < 0) return;
    F.saveDraft();
    var curOff = F.form.type === 'officer';
    F.openForm(type, null, {
      date: C.val('fDate'), title: curOff ? (F.form.officerType || '') : C.val('fTitle'), place: C.val('fPlace'), body: F.bodyVal(),
      people: (F.form.people || []).slice(), eventId: F.form.eventId || null, _draftTypeSwitch: true,
      officerType: curOff ? (F.form.officerType || '') : ''
    });
  };

  /* preset(선택): { title, date, place, body, people, eventId } — 새 등록 값을 미리 채우고 저장 시 eventId로 일정과 연결 */
  /* 1225-63: 일정 연동 없이는 새 교제록을 작성할 수 없다. 기존 기록(편집 id)은 그대로 열 수 있다. */
  F.NO_EVENT_MSG = '달력 일정 불러오기로 먼저 일정을 연결해 주세요.';
  F.canCreateNew = function (preset) {
    var eid = (preset && typeof preset === 'object') ? String(preset.eventId || '') : '';
    if (!eid) return false;
    return F.eventLinkValid((C.data.together_events || {})[eid]);
  };
  F.openForm = function (type, id, preset) {
    if (!C.auth.isOfficer()) { C.toast('교제록 작성·수정은 임원 이상만 할 수 있습니다.', 'info'); return; }
    /* 1225-63: 연결된 일정(eventId) 없는 새 기록 생성 차단 — 코드·콘솔에서 직접 불러도 막고 안내한다 */
    if (!id && !F.canCreateNew(preset)) { C.toast(F.NO_EVENT_MSG, 'info'); return; }
    /* 1225-49 → 1225-73: 부서 교제록은 통합 포스터 화면. 기존 기록 수정은 반드시 수정 잠금을 먼저 잡는다 */
    if (type === 'dept') {
      if (id) { F.startEdit('dept', id); return; }
      F.openDeptUnified(null, preset); return;
    }
    preset = (preset && typeof preset === 'object' && !Array.isArray(preset)) ? preset : null;
    var e = id ? (C.data.together_fellowship || {})[id] : null;
    var draftKey = F.draftKeyFor(type, id || null, preset && preset.eventId);
    var draft = (preset && (preset._skipDraft || preset._draftTypeSwitch)) ? null : F.loadDraft(draftKey);
    if (draft && !id && preset && preset.eventId && draft.type) type = draft.type;
    var t = F.TYPES[type] || F.TYPES.officer;
    var isOff53 = type === 'officer';
    var basePeople = F.dedupePeople(e && Array.isArray(e.people) ? e.people : (preset && Array.isArray(preset.people) ? preset.people : []));
    var initPeople = draft ? F.dedupePeople(draft.people) : basePeople.slice();
    /* 1225-53: 임원교제 종류 — 기존 기록은 officerType/제목 키워드로 호환 분류, 일정에서 오면 일정 제목으로 추론 */
    var baseOfficerType = isOff53 ? (e ? F.officerTypeOf(e)
      : ((preset && F.OFFICER_TYPES.indexOf(preset.officerType) >= 0) ? preset.officerType
        : (F.officerTypeFromTitle(preset && preset.title) || F.OFFICER_DEFAULT))) : '';
    var initOfficerType = isOff53 ? ((draft && (F.OFFICER_TYPES.indexOf(draft.officerType) >= 0 ? draft.officerType
      : F.officerTypeFromTitle(draft.officerType || draft.title))) || baseOfficerType) : '';
    F.form = {
      type: type, id: id || null,
      ref: id ? ('fellowship:' + id) : null,
      baseUpdatedAt: id && e ? Number(e.updatedAt || 0) : 0,
      editMode: !!id,
      officerType: initOfficerType,
      people: initPeople,
      /* 1225-54: 임원교제·심방교제도 사진 첨부(최대 4장 · 작게 압축해 together_fellowship/<id>/photos 에 저장) */
      photos: F.entryPhotos(e),
      eventId: null, draftKey: draftKey, restoredDraft: !!draft,
      basePreset: preset ? { date: preset.date, title: preset.title, place: preset.place, body: preset.body, people: preset.people, eventId: preset.eventId, officerType: preset.officerType } : null
    };
    /* 1225-61: 연결 상태 — 원본 eventId(끊긴 연결 포함)를 보존하고, 연결 일정이 있으면 그 id를 쓴다 */
    var rawEventId = id ? String((e && e.eventId) || '') : String((preset && preset.eventId) || '');
    var linkedEv = id ? F.linkedEvent(Object.assign({ id: id }, e || {}))
      : (rawEventId ? F.linkedEvent({ id: null, eventId: rawEventId }) : null);
    F.form.eventId = linkedEv ? linkedEv.id : rawEventId;
    F.form.eventOrigId = id ? (linkedEv ? linkedEv.id : rawEventId) : '';
    F.form.linkPicking = false;
    /* 1225-94: 연결된 심방일정에 체크된 부서원은 심방교제록 「심방 대상자」에 자동 체크 */
    if (type === 'visit' && linkedEv) {
      var evVisitNames = F.visitMemberNamesOf(linkedEv);
      if (evVisitNames.length) {
        initPeople = F.dedupePeople((initPeople || []).concat(evVisitNames));
        F.form.people = F.dedupePeople((F.form.people || []).concat(evVisitNames));
      }
    }
    var baseDate = e && C.isYmd(e.date) ? e.date : (preset && C.isYmd(preset.date) ? preset.date : C.today());
    var basePlace = e ? (e.place || '') : (preset ? (preset.place || '') : '');
    var baseTitle = isOff53 ? baseOfficerType : (e ? (e.title || '') : (preset ? (preset.title || '') : ''));
    var baseBody = e ? (e.body || '') : (preset ? (preset.body || '') : '');
    var initDate = draft && C.isYmd(draft.date) ? draft.date : baseDate;
    var initPlace = draft ? draft.place : basePlace;
    var initTitle = isOff53 ? initOfficerType : (draft ? draft.title : baseTitle);
    var initBody = draft ? draft.body : baseBody;
    F.form.baseSnapshot = {
      type: type, date: baseDate, title: baseTitle, officerType: baseOfficerType, place: basePlace, body: baseBody,
      people: basePeople.slice(), peopleAdd: '', existingEventId: F.form.eventId || '', alsoEvent: false, eventTypeId: ''
    };
    F.form.snapshot = draft ? Object.assign({}, draft, { type: type, date: initDate, title: initTitle, officerType: initOfficerType, people: initPeople.slice(), existingEventId: F.form.eventId || '' }) : Object.assign({}, F.form.baseSnapshot);
    /* 1225-94: 심방일정에서 자동 체크된 대상자는 저장 전까지 변경으로 치지 않는다(임시저장 오작동 방지) */
    if (type === 'visit' && linkedEv && !draft) F.form.snapshot.people = initPeople.slice();
    /* 일정 카드에서 등록할 때만 종류 선택(부서/임원/심방) — 탭에서 직접 열면 그 탭 종류 그대로 */
    var typeSel = (!id && F.form.eventId)
      ? '<div class="form-grid"><label class="cfg-lab">교제록 종류<select class="input" id="fTypeSel" onchange="TG.fellowship.setFormType(this.value)">' +
        ['dept', 'officer', 'visit'].map(function (k) {
          return '<option value="' + k + '"' + (k === type ? ' selected' : '') + '>' + C.esc(F.TYPES[k].label) + '</option>';
        }).join('') + '</select></label></div>'
      : '';
    var pool = F.dedupePeople(F.peoplePoolFor(type));
    var extra = initPeople.filter(function (p) { return pool.indexOf(p) < 0; });
    F._pool = F.dedupePeople(pool.concat(extra));
    F._extra = extra.slice();
    /* 1225-53: 임원교제는 수동 제목 입력칸 대신 3종 선택 — 고른 종류가 그대로 제목(title)이 된다 */
    var titleHtml = isOff53
      ? '<div class="flabel" id="fOffTypeLabel">임원교제 종류 <span class="muted small">선택한 종류가 제목이 됩니다</span></div>' +
        '<div class="chip-row f-offtypes" id="fOffTypes" role="radiogroup" aria-label="임원교제 종류">' +
        F.officerTypes().map(function (tp, ti) {
          var on = tp.name === initOfficerType;
          return '<button type="button" class="chip f-offtype' + (on ? ' active' : '') + '" id="fOffType_' + ti + '" data-ot="' + C.esc(tp.name) + '" data-oid="' + C.esc(tp.id) + '" style="--offdot:' + C.esc(tp.color) + ';--offbg:' + C.esc(F.officerTint(tp.color)) + '" role="radio" aria-checked="' + (on ? 'true' : 'false') + '" aria-pressed="' + (on ? 'true' : 'false') + '" onclick="TG.fellowship.setOfficerType(this.getAttribute(\'data-ot\'))"><i class="off-dot" style="background:' + C.esc(tp.color) + '" aria-hidden="true"></i>' + C.esc(tp.name) + '</button>';
        }).join('') + '</div>'
      : '<label class="flabel" for="fTitle">' + (type === 'visit' ? '제목 (심방 대상·목적)' : (type === 'dept' ? '제목 (모임명)' : '제목 (모임명)')) + '</label>' +
        '<input class="input" id="fTitle" type="text" placeholder="' + (type === 'visit' ? '예: 김OO 성도 가정 심방' : '예: 12월 부서 교제의 밤') + '" value="' + C.esc(initTitle) + '">';
    /* 1225-54: 임원교제·심방교제 사진 첨부 칸 (최대 4장 · 미리보기 썸네일 · 개별 삭제) */
    var photoSectionHtml = '<div class="flabel">사진 <span class="muted small">최대 4장 · 자동으로 작게 압축</span></div>' +
      '<div class="f-photo-row" id="fPhotoRow">' + F.formPhotosHtml() + '</div>' +
      '<div class="f-photo-addrow"><label class="btn small ghost f-photo-add" for="fPhotos">📷 사진 추가<input type="file" id="fPhotos" class="f-photo-file" accept="image/*" multiple onchange="TG.fellowship.addPhotoFiles(this)"></label></div>' +
      '<div class="foot-note f-photo-note" id="fPhotoNote">사진은 작게 압축해 함께 저장돼요 (최대 4장)</div>';
    var html = '' + typeSel +
      '<div class="form-grid">' +
      '<label class="cfg-lab">날짜<input class="input" id="fDate" type="date" value="' + C.esc(initDate) + '"></label>' +
      '<label class="cfg-lab">장소<input class="input" id="fPlace" type="text" placeholder="예: 교회 2층 청년부실" value="' + C.esc(initPlace) + '"></label>' +
      '</div>' +
      titleHtml +
      '<div class="flabel">' + (type === 'visit' ? '심방 대상자' : (type === 'officer' ? '참석 임원' : '참석자')) + ' <span class="muted small">' + (type === 'officer' ? '임원 계정을 누르면 참석 선택' : '부서원을 누르면 참석 선택 · 직접 입력도 가능') + '</span></div>' +
      '<div id="fPeopleBox" class="people-box">' + F.peopleBoxHtml() + '</div>' +
      '<div class="field-with-btn"><input class="input" id="fPeopleAdd" type="text" placeholder="이름 직접 입력" value="' + C.esc(draft ? draft.peopleAdd : '') + '" onkeydown="if(event.key===\'Enter\'){event.preventDefault();TG.fellowship.addPerson()}">' +
      '<button type="button" class="btn ghost" onclick="TG.fellowship.addPerson()">추가</button></div>' +
      '<label class="flabel" for="fBody">본문 (교제 내용·기도제목) <span class="muted small">글자 꾸미기 · 체크박스 · 이모티콘</span></label>' +
      /* 1225-92: 삼성 노트(갤럭시 노트) 스타일 편집 툴바 + 리치 텍스트 편집기(contenteditable) — 저장 필드는 기존 body 그대로 */
      C.rich.toolbarHtml('fBodyToolbar') +
      '<div class="input textarea rt-editor" id="fBody" contenteditable="true" role="textbox" aria-multiline="true" aria-label="본문 (교제 내용·기도제목)" data-placeholder="나눈 이야기, 기도제목, 은혜를 적어 주세요">' + C.rich.editorHtml(initBody) + '</div>' +
      photoSectionHtml +
      /* 1225-61: 연결된 일정 표시(📅 M/D (요일) 제목) + 교체·연동 해제 버튼 + 미연결/교체 시 선택 드롭다운 */
      '<div class="f-evlink-wrap" id="fEventLinkBox">' + F.formLinkBoxHtml() + '</div>' +
      (draft ? '<div class="foot-note" id="fDraftNote">💾 임시저장된 내용을 불러왔어요. <button type="button" class="linklike" id="fDraftClear" onclick="TG.fellowship.clearDraft()">임시저장 지우기</button></div>' : '') +
      '<div class="modal-actions"><button type="button" class="btn ghost" id="fCancelBtn" onclick="' + (id ? 'TG.fellowship.cancelEdit()' : 'TG.closeModal()') + '">취소</button>' +
      /* 1225-53: 포스터 기능은 부서교제록에만 — 임원교제·심방교제 폼에는 포스터 버튼 없음 */
      '<button type="button" class="btn primary" id="fSaveBtn" onclick="TG.fellowship.saveForm()">' + (id ? '수정 완료' : '저장') + '</button></div>';
    C.modal((id ? '✏️ ' : '➕ ') + t.label, html, { wide: true, id: 'fFormModal', onClose: function () { F.saveDraft(); F._releaseFormLock(); } });
    F.bindDraftAutosave();
    /* 1225-91 → 1225-92: 본문 편집기 자동 확장 + 툴바 연결 (툴바 클릭 시 편집기 선택 유지) */
    var bodyTa = C.$('fBody');
    if (bodyTa) {
      C.rich.attach(bodyTa, C.$('fBodyToolbar'));
      if (typeof window !== 'undefined' && window.requestAnimationFrame) window.requestAnimationFrame(function () { F.autoGrow(bodyTa); });
      else F.autoGrow(bodyTa);
    }
    if (id && C.editGuard) {
      F._formRef = F.form.ref;
      F._formBase = F.form.baseUpdatedAt;
      if (!C.editGuard.isHeld(F._formRef)) {
        C.editGuard.acquire(F._formRef, { baseUpdatedAt: F._formBase }).then(function (res) {
          if (!res || !res.ok) F._applyLockedForm(F._formRef, res && res.lock);
        });
      }
    } else { F._formRef = null; F._formBase = 0; }
  };
  F._formRef = null; F._formBase = 0;
  F._releaseFormLock = function () {
    if (F._formRef && C.editGuard) { try { C.editGuard.release(F._formRef); } catch (e) {} }
    F._formRef = null; F._formBase = 0;
  };
  F._applyLockedForm = function (ref, lock) {
    if (typeof document === 'undefined' || !document.querySelector) return;
    var box = document.querySelector('#modalRoot .modal-box'); if (!box) return;
    var body = box.querySelector('.modal-body');
    if (body && !C.$('egLockBanner')) {
      var b = document.createElement('div'); b.id = 'egLockBanner'; b.className = 'eg-lock-banner';
      b.textContent = C.editGuard.lockLabel(lock || { by: '다른 사용자' });
      body.insertBefore(b, body.firstChild);
    }
    Array.prototype.forEach.call(box.querySelectorAll('input, textarea, select, button'), function (el) {
      if (el.classList.contains('modal-x') || el.id === 'fCancelBtn') return;
      el.disabled = true;
    });
    /* 1225-92: 잠긴 폼에서는 리치 텍스트 편집기도 읽기 전용 */
    Array.prototype.forEach.call(box.querySelectorAll('[contenteditable="true"]'), function (el) {
      el.setAttribute('contenteditable', 'false'); el.classList.add('rt-readonly');
    });
    var sb = C.$('fSaveBtn'); if (sb) sb.disabled = true;
  };
  F.cancelEdit = function () {
    if (!F.form) { try { C.closeModal(); } catch (e) {} return; }
    if (F.form.id && F.form.draftKey && C.lsDel) C.lsDel(F.form.draftKey);
    F._releaseFormLock();
    F.form = null;
    try { C.closeModal(); } catch (e) {}
    F.renderCurrent();
  };
  F.startEdit = async function (type, id, opts) {
    if (!C.auth.isOfficer()) { C.toast('교제록 작성·수정은 임원 이상만 할 수 있습니다.', 'info'); return false; }
    var e = id ? ((C.data.together_fellowship || {})[id]) : null;
    if (!e) { C.toast('교제록을 찾을 수 없습니다.', 'error'); return false; }
    type = type || e.type || 'dept';
    var ref = 'fellowship:' + id;
    var res = C.editGuard.isHeld(ref) ? { ok: true } : await C.editGuard.acquire(ref, { baseUpdatedAt: Number(e.updatedAt || 0) });
    if (!res || !res.ok) {
      if (res && res.lock) { C.editGuard.markLocked(ref, res.lock); C.toast(C.editGuard.lockLabel(res.lock), 'info'); }
      else C.toast('수정 잠금을 얻지 못했습니다. 잠시 후 다시 시도해 주세요.', 'error');
      return false;
    }
    if (type === 'dept') F.openPoster({ id: id, type: 'dept', editMode: true, _lockHeld: true });
    else F.openForm(type, id);
    return true;
  };
  /* 1225-53 → 1225-54: 임원교제 태그 선택 — 이름(또는 태그 id)을 받아 F.form.officerType 에 이름을 둔다 */
  F.setOfficerType = function (tp) {
    if (!F.form || F.form.type !== 'officer') return;
    var name = String(tp == null ? '' : tp);
    if (F.OFFICER_TYPES.indexOf(name) < 0) { var rec = F.officerTypeById(name); if (rec) name = rec.name; }
    if (F.OFFICER_TYPES.indexOf(name) < 0) return;
    F.form.officerType = name;
    tp = name;
    var box = C.$('fOffTypes');
    if (box) Array.prototype.forEach.call(box.querySelectorAll('.f-offtype'), function (b) {
      var on = b.getAttribute('data-ot') === tp;
      b.classList.toggle('active', on);
      b.setAttribute('aria-checked', on ? 'true' : 'false');
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    F.saveDraft();
  };

  F.peopleBoxHtml = function () {
    var pool = (F._pool || []).slice();
    var sel = F.dedupePeople((F.form && F.form.people) || []);
    var names = F.dedupePeople(pool.concat(sel));
    var tools = '<div class="people-tools">' +
      '<button type="button" class="mini-btn" id="fPeopleAll" onclick="TG.fellowship.setAllPeople(true)">✓ 전체 선택</button>' +
      '<button type="button" class="mini-btn" id="fPeopleNone" onclick="TG.fellowship.setAllPeople(false)">전체 해제</button>' +
      '<span class="muted small people-count">' + sel.length + '명 선택</span></div>';
    if (!names.length) return tools + '<div class="muted small">등록된 후보가 없습니다. 아래에서 이름을 직접 입력하세요.</div>';
    var chips = '<div class="people-chips">' + names.map(function (n) {
      var on = sel.indexOf(n) >= 0;
      return '<button type="button" class="person-toggle' + (on ? ' on' : '') + F.personCls(n) + '" data-p="' + C.esc(n) + '" aria-pressed="' + (on ? 'true' : 'false') + '" onclick="TG.fellowship.togglePerson(this.getAttribute(\'data-p\'))">' + (on ? '✓ ' : '') + C.esc(n) + '</button>';
    }).join('') + '</div>';
    return tools + chips;
  };
  F.renderPeopleBox = function () { var box = C.$('fPeopleBox'); if (box) box.innerHTML = F.peopleBoxHtml(); };
  F.togglePerson = function (name) {
    if (!F.form) return;
    var cn = F.canonName(name);
    var list = F.dedupePeople(F.form.people || []);
    var i = list.indexOf(cn);
    if (i >= 0) list.splice(i, 1); else if (cn) list.push(cn);
    F.form.people = list;
    F.renderPeopleBox();
    F.saveDraft();
  };
  F.setAllPeople = function (on) {
    if (!F.form) return;
    if (on) {
      F.form.people = F.dedupePeople((F._pool || []).concat(F._extra || []));
    } else F.form.people = [];
    F.renderPeopleBox();
    F.saveDraft();
  };
  F.addPerson = function () {
    if (!F.form) return;
    var inp = C.$('fPeopleAdd'); if (!inp) return;
    var names = F.dedupePeople(String(inp.value || '').split(','));
    if (!names.length) return;
    var list = F.dedupePeople(F.form.people || []);
    names.forEach(function (n) { if (list.indexOf(n) < 0) list.push(n); });
    F.form.people = list;
    inp.value = '';
    F._pool = F.dedupePeople((F._pool || []).concat(names));
    F._extra = F.dedupePeople((F._extra || []).concat(names));
    F.renderPeopleBox();
    F.saveDraft();
  };

  F.saveForm = async function (force) {
    try {
      if (!F.form) return;
      var me = C.auth.me(); if (!me) throw new Error('로그인이 필요합니다.');
      var date = C.val('fDate'), place = C.val('fPlace'), body = F.bodyVal();
      var type = F.form.type, id = F.form.id;
      var ref = id ? ('fellowship:' + id) : null;
      var prevRec = id ? C.clone((C.data.together_fellowship || {})[id] || null) : null;
      /* 1225-53: 임원교제 제목 = 선택한 종류(3종). 나머지는 기존 제목 입력칸 그대로 */
      var title = type === 'officer'
        ? (F.OFFICER_TYPES.indexOf(F.form.officerType) >= 0 ? F.form.officerType : F.OFFICER_DEFAULT)
        : C.val('fTitle');
      if (!C.isYmd(date)) throw new Error('날짜를 선택하세요.');
      if (!title) throw new Error('제목을 입력하세요.');
      var people = F.dedupePeople(F.form.people || []);
      /* 1225-61: 연결 일정은 폼 상태(F.form.eventId)가 유일한 기준 — 「연결 안 함」·「연동 해제」·「교체」 모두 여기 반영된다 */
      var newEventId = String(F.form.eventId || '');
      var origEventId = String(F.form.eventOrigId || '');
      /* 1225-63: 일정 연동 없는 새 교제록 저장 차단(작성 중 연동 해제 포함) — 기존 기록 수정은 그대로 */
      if (!id && !F.eventLinkValid((C.data.together_events || {})[newEventId])) throw new Error(F.NO_EVENT_MSG);
      if (newEventId) {
        var pickedEv = (C.data.together_events || {})[newEventId];
        if (!F.eventLinkValid(pickedEv)) {
          if (newEventId !== origEventId) throw new Error('선택한 일정을 찾을 수 없습니다.');
        } else {
          var otherF = (C.events && C.events.linkedFellowship) ? C.events.linkedFellowship(Object.assign({ id: newEventId }, pickedEv)) : null;
          if ((otherF && otherF.id !== id) || (pickedEv.fellowshipId && pickedEv.fellowshipId !== id && F.fellowshipRefExists(pickedEv.fellowshipId))) throw new Error('이미 다른 교제록과 연결된 일정입니다.');
        }
      }
      /* 동시 등록은 새 등록 + 아직 연결 없음일 때만 */
      var alsoBox = C.$('fAlsoEvent');
      var alsoEvent = !id && !newEventId && !!(alsoBox && alsoBox.checked);
      var eventTypeId = alsoEvent ? C.val('fEventType') : '';
      if (alsoEvent && C.events && C.events.types) {
        var evTypes = C.events.types();
        if (eventTypeId && !evTypes.some(function (t) { return t.id === eventTypeId; })) eventTypeId = evTypes.length ? evTypes[0].id : '';
      }
      var btn = C.$('fSaveBtn'); if (btn) btn.disabled = true;
      if (id && C.editGuard) {
        var base = (F._formBase != null && F._formBase !== undefined) ? F._formBase : Number((prevRec && prevRec.updatedAt) || 0);
        var lr = C.editGuard.isHeld(ref) ? { ok: true } : await C.editGuard.acquire(ref, { baseUpdatedAt: base });
        if (!lr || !lr.ok) {
          F._applyLockedForm(ref, lr && lr.lock);
          if (lr && lr.lock) C.toast(C.editGuard.lockLabel(lr.lock), 'info');
          else { if (!(lr && lr.code)) C.toast('수정 잠금을 얻지 못했습니다. 잠시 후 다시 시도해 주세요.', 'error'); var b0 = C.$('fSaveBtn'); if (b0) b0.disabled = false; }
          return;
        }
        if (!force) {
          var cf = await C.editGuard.checkConflict(ref, base);
          if (cf.conflict) {
            var choice = await C.editGuard.promptConflict();
            if (choice === 'cancel') { var b1 = C.$('fSaveBtn'); if (b1) b1.disabled = false; return; }
            if (choice === 'reload') { await F.reloadAfterConflict(); return; }
            if (cf.remote) prevRec = C.clone(cf.remote);
          }
        }
        if (prevRec) await C.editGuard.saveBackup(ref, prevRec, me);
      }
      /* 1225-54: 임원교제·심방교제는 사진(최대 4장 · 압축 data URL)도 함께 저장 */
      var photos = F.entryPhotos({ photos: (F.form.photos || []) });
      if (id) {
        var patch = { date: date, title: title, people: people, place: place, body: body, photos: photos, updatedAt: Date.now(), updatedBy: me.name || me.id };
        if (type === 'officer') { patch.officerType = title; patch.officerTypeId = F.officerTypeIdFromName(title) || F.officerDefaultId(); }
        /* 1225-61: 본문·참석자·사진은 평탄 multi-path 키로 저장 — eventId 연결은 아래 전용 평탄 PATCH */
        var flat = {};
        Object.keys(patch).forEach(function (k) { flat[id + '/' + k] = patch[k]; });
        await C.db.patch('together_fellowship', flat);
        if (C.history) await C.history.log('fellowship', id, 'update', patch.title || (prevRec && F.recordDisplayTitle(prevRec)) || '', prevRec, Object.assign({}, prevRec || {}, patch));
        if (origEventId !== newEventId) await F.applyEventLinkPatch(id, origEventId, newEventId);
        /* 1225-62: 교제록 → 일정 fellowshipNote 연동은 부서교제(dept)만 — 임원·심방은 일정 fellowshipNote 를 건드리지 않는다 */
        if (newEventId && type === 'dept') await F.syncRecordContentToEvent({ title: title, body: body, officerType: type === 'officer' ? title : '' }, newEventId, type);
        C.toast('수정되었습니다.', 'success');
      } else {
        var rec = { type: type, date: date, title: title, people: people, place: place, body: body, photos: photos, author: me.name || me.id, authorKey: me.key, createdAt: Date.now() };
        if (type === 'officer') { rec.officerType = title; rec.officerTypeId = F.officerTypeIdFromName(title) || F.officerDefaultId(); }
        if (newEventId) rec.eventId = newEventId;
        var key = await C.db.post('together_fellowship', rec);
        if (key && C.history) await C.history.log('fellowship', key, 'create', rec.title || '', null, rec);
        var alsoErr = null;
        if (alsoEvent) {
          try {
            if (!key) throw new Error('교제록 키를 받지 못했습니다.');
            await C.db.post('together_events', {
              title: title, typeId: eventTypeId, start: date, end: '', time: '', place: place, note: body,
              checklist: [], repeat: '', repeatUntil: '',
              author: me.name || me.id, authorKey: me.key, createdAt: Date.now(), fellowshipId: key
            });
          } catch (err) { alsoErr = err; }
        }
        if (alsoErr) C.toast('교제록은 저장됐지만 일정 동시 등록에 실패했습니다. 교제록 카드에서 일정을 따로 등록할 수 있습니다.', 'error');
        else if (alsoEvent) C.toast('교제록과 일정이 함께 저장되었습니다.', 'success');
        else C.toast('교제록이 저장되었습니다.', 'success');
        if (newEventId && key) {
          await F.writeEventFellowship(newEventId, key);
          if (type === 'dept') await F.syncRecordContentToEvent(rec, newEventId, type);
        }
      }
      if (C.lsDel && F.form.draftKey) C.lsDel(F.form.draftKey);
      F._releaseFormLock();
      F.form = null;
      C.closeModal();
      F.renderCurrent();
    } catch (e) {
      if (!e.code) C.toast(e.message || '오류', 'error');
      var b = C.$('fSaveBtn'); if (b) b.disabled = false;
    }
  };

  F.reloadAfterConflict = async function () {
    F._releaseFormLock();
    if (F.form) { F.form = null; try { C.closeModal(); } catch (e) {} }
    try { if (window.TGPoster && TGPoster.close) TGPoster.close(); } catch (e) {}
    try { if (C.db && C.db.load) await C.db.load(); } catch (e) {}
    try { if (C.refreshUI) C.refreshUI(); F.renderCurrent(); } catch (e) {}
    C.toast('최신 내용을 불러왔습니다.', 'info');
  };

  /* ---------- 1225-48: 교제록 포스터 ----------
     참고 페이지(youth-fellowship-poster)의 기능을 fellowship-poster.js 로 옮겼다.
     · 카드의 「🖼 포스터」: 열람 가능한 교제록이면 누구나 포스터 생성·이미지 저장. DB 저장은 편집 권한(임원 또는 본인 글)일 때만.
     · 폼의 「🖼 포스터」: 지금 적은 값(초안)으로 포스터를 연다. 저장하면 같은 id 로 갱신하거나 새 기록을 만든다.
     · 단체사진은 기기에만 쓰고 DB 에는 저장하지 않는다(사진 설명 cap 만 저장). */
  F.entryXmeta = function (e) {
    if (!e) return '';
    var xm = [];
    if (e.meetType === '부서별교제') xm.push((e.deptName ? e.deptName + ' ' : '') + '부서별교제');
    if (e.speaker) xm.push('강사 ' + e.speaker);
    if (e.topic) xm.push('말씀 ' + e.topic);
    return xm.join(' · ');
  };
  /* 1225-49: 카드 메타에서 제목과 똑같은 문구(예: 제목이 '동행부 부서별교제'일 때 유형 줄)는 빼서 중복 없이 */
  F.cardXmeta = function (e) {
    var x = F.entryXmeta(e); if (!x) return '';
    var t = String((e && e.title) || '').trim();
    return x.split(' · ').filter(function (part) { return String(part).trim() !== t; }).join(' · ');
  };
  F.entryPrayHtml = function (e) {
    var px = (Array.isArray(e && e.pray) ? e.pray : []).filter(function (p) { return Array.isArray(p) && (p[0] || p[1]); });
    if (!px.length) return '';
    return '<div class="fp-xpray">' + px.map(function (p) {
      return '<div class="fp-xpray-li">🙏 ' + C.esc(String(p[0] || '') + (p[0] && p[1] ? ' — ' : '') + String(p[1] || '')) + '</div>';
    }).join('') + '</div>';
  };
  /* ---------------- 1225-54: 임원교제·심방교제 사진 (최대 4장 · 압축 저장 · 카드 썸네일 · 크게 보기) ---------------- */
  F.entryPhotos = function (e) {
    return (Array.isArray(e && e.photos) ? e.photos : []).filter(function (u) { return typeof u === 'string' && u; }).slice(0, 4);
  };
  F.cardPhotosHtml = function (e) {
    var ph = F.entryPhotos(e);
    if (!ph.length) return '';
    var id = String((e && e.id) || '');
    return '<div class="f-photo-grid fcard-photos" data-count="' + ph.length + '">' + ph.map(function (u, i) {
      return '<button type="button" class="f-photo-th" data-i="' + i + '" aria-label="사진 ' + (i + 1) + ' 크게 보기" onclick="TG.fellowship.openPhotoView(\'' + F.jsq(id) + '\',' + i + ')"><img src="' + C.esc(u) + '" alt="사진 ' + (i + 1) + '"></button>';
    }).join('') + '</div>';
  };
  F.openPhotoView = function (id, idx) {
    var e = (C.data.together_fellowship || {})[id] || {};
    var ph = F.entryPhotos(e);
    if (!ph.length) return;
    var i = Math.max(0, Math.min(ph.length - 1, Number(idx) || 0));
    var html = '<div class="f-photo-lb" id="fPhotoLb">' +
      '<img class="f-photo-big" id="fPhotoBig" src="' + C.esc(ph[i]) + '" alt="사진 ' + (i + 1) + '">' +
      '<div class="f-photo-lb-bar">' +
      '<button type="button" class="btn small ghost" id="fPhotoPrev"' + (ph.length < 2 ? ' disabled' : '') + ' onclick="TG.fellowship.openPhotoView(\'' + F.jsq(id) + '\',' + ((i + ph.length - 1) % ph.length) + ')">◀</button>' +
      '<span class="f-photo-lb-n" id="fPhotoLbN">' + (i + 1) + ' / ' + ph.length + '</span>' +
      '<button type="button" class="btn small ghost" id="fPhotoNext"' + (ph.length < 2 ? ' disabled' : '') + ' onclick="TG.fellowship.openPhotoView(\'' + F.jsq(id) + '\',' + ((i + 1) % ph.length) + ')">▶</button>' +
      '</div></div>';
    C.modal('📷 사진', html, { wide: true, id: 'fPhotoModal' });
  };
  /* 폼 사진 칸: 저장된/추가한 사진 섬네일 + 삭제 버튼 */
  F.formPhotosHtml = function () {
    var ph = (F.form && Array.isArray(F.form.photos)) ? F.form.photos : [];
    if (!ph.length) return '<div class="f-photo-empty muted small" id="fPhotoEmpty">첨부된 사진이 없습니다.</div>';
    return ph.map(function (u, i) {
      return '<div class="f-photo-th f-photo-edit" data-i="' + i + '">' +
        '<img src="' + C.esc(u) + '" alt="사진 ' + (i + 1) + '">' +
        '<button type="button" class="f-photo-del" id="fPhotoDel_' + i + '" aria-label="사진 ' + (i + 1) + ' 삭제" onclick="TG.fellowship.removePhoto(' + i + ')">✕</button>' +
        '</div>';
    }).join('') + (ph.length >= 4 ? '<div class="f-photo-max muted small" id="fPhotoMax">4장 모두 선택됨</div>' : '');
  };
  F.renderFormPhotos = function () {
    var box = C.$('fPhotoRow');
    if (box) box.innerHTML = F.formPhotosHtml();
  };
  F.removePhoto = function (i) {
    if (!F.form || !Array.isArray(F.form.photos)) return;
    F.form.photos.splice(i, 1);
    F.renderFormPhotos();
    F.saveDraft();
  };
  /* 테스트·내부용: 이미 있는 data URL 을 그대로 폼 사진으로 설정 */
  F.setFormPhotos = function (arr) {
    if (!F.form) return;
    F.form.photos = F.entryPhotos({ photos: arr || [] });
    F.renderFormPhotos();
  };
  F.readPhotoFile = function (file) {
    return new Promise(function (res) {
      try {
        var fr = new FileReader();
        fr.onload = function () { res(String(fr.result || '')); };
        fr.onerror = function () { res(''); };
        fr.readAsDataURL(file);
      } catch (e) { res(''); }
    });
  };
  /* 사진 data URL 들을 긴 변 800px·JPEG 0.65 로 압축(한 장이 크면 0.45, 4장 합계가 크면 640px 0.45 재압축) 후 폼에 반영 — 최대 4장 */
  F.addPhotosData = function (urls) {
    if (!F.form) return Promise.resolve([]);
    var TP = window.TGPoster;
    var cur = (F.form.photos || []).slice();
    var room = Math.max(0, 4 - cur.length);
    var take = (urls || []).filter(Boolean).slice(0, room);
    if (!take.length) return Promise.resolve(cur);
    var PH = (TP && TP.PHOTO) || { maxSide: 800, quality: 0.65, oneMax: 160000, fallbackSide: 640, fallbackQ: 0.45 };
    var shrink = (TP && TP.shrinkDataUrl) ? TP.shrinkDataUrl : function (u) { return Promise.resolve(u); };
    var fitAll = (TP && TP.fitPhotos) ? TP.fitPhotos : function (a) { return Promise.resolve(a); };
    return Promise.all(take.map(function (u) {
      return shrink(u, PH.maxSide, PH.quality).then(function (out) {
        if (out && out.length > PH.oneMax) return shrink(u, PH.maxSide, PH.fallbackQ);
        return out;
      });
    })).then(function (arr) {
      var next = cur.concat(arr.filter(Boolean));
      return fitAll(next).then(function (safe) {
        if (F.form) {
          F.form.photos = F.entryPhotos({ photos: safe });
          F.renderFormPhotos();
          F.saveDraft();
          return F.form.photos;
        }
        return F.entryPhotos({ photos: safe });
      });
    });
  };
  F.addPhotoFiles = function (input) {
    if (!F.form) return Promise.resolve([]);
    var files = Array.prototype.slice.call((input && input.files) || []);
    if (!files.length) return Promise.resolve([]);
    var room = Math.max(0, 4 - (F.form.photos || []).length);
    if (room <= 0) { C.toast('사진은 최대 4장까지 넣을 수 있어요.', 'info'); try { input.value = ''; } catch (e) {} return Promise.resolve([]); }
    files = files.slice(0, room);
    return Promise.all(files.map(F.readPhotoFile)).then(function (urls) {
      try { input.value = ''; } catch (e) {}
      return F.addPhotosData(urls);
    });
  };
  function splitNames(v) {
    var out = [], seen = {};
    String(v == null ? '' : v).split(/[\s,，、;]+/).forEach(function (s) {
      s = s.trim(); if (!s || seen[s]) return; seen[s] = 1; out.push(s);
    });
    return out;
  }
  F.defaultOrg = function (type) { return type === 'officer' ? '동행부 임원' : '동행부'; };
  F.DEPT_DEFAULT = '동행부';
  /* 제목(카드 표시)을 비우면 자동으로 쓰는 기본 제목: 「모임 이름 + 부서별교제」 */
  F.deptAutoTitle = function (org) { return (String(org || '').trim() || F.DEPT_DEFAULT) + ' 부서별교제'; };
  /* 형제·자매 명단을 합쳐 중복을 뺀 이름 상태 — 미리보기·칩·저장이 같은 값을 쓴다 */
  F.nameState = function (names, names2) {
    var seen = {}, b = [], s = [];
    splitNames(names).forEach(function (n) { if (!seen[n]) { seen[n] = 1; b.push(n); } });
    splitNames(names2).forEach(function (n) { if (!seen[n]) { seen[n] = 1; s.push(n); } });
    return { b: b, s: s };
  };
  /* 부서원 칩 이름 → 성별(b/s) 지도 */
  F.memberGenderMap = function (pool) {
    var map = {};
    (pool || []).forEach(function (n) {
      var g = memberGender(n);
      if (!g && /[가-힣][bBsS]$/.test(String(n))) g = String(n).slice(-1).toLowerCase();
      if (g) map[n] = g;
    });
    return map;
  };
  /* 참석자를 together_members 의 b(형제)/s(자매) 구분으로 나눈다 — 모르는 이름은 형제 칸으로 */
  F.namesFromPeople = function (people) {
    var b = [], s = [];
    (people || []).forEach(function (p) {
      var nm = memberDisplay(String(p || '').trim()); if (!nm) return;
      var g = memberGender(nm);
      if (g === 's') { if (s.indexOf(nm) < 0) s.push(nm); }
      else if (b.indexOf(nm) < 0) b.push(nm);
    });
    return { names: b.join(', '), names2: s.join(', ') };
  };
  /* 교제록 기록(+폼 초안) → 포스터에 채울 값. 저장된 names/names2 가 있으면 그 값 우선 */
  F.posterEntry = function (type, rec, seed) {
    var src = {};
    if (rec) Object.keys(rec).forEach(function (k) { src[k] = rec[k]; });
    if (seed) ['date', 'title', 'body', 'place', 'people'].forEach(function (k) { if (seed[k] !== undefined) src[k] = seed[k]; });
    var hasNames = (typeof src.names === 'string' || typeof src.names2 === 'string');
    var nm;
    if (hasNames) { var st0 = F.nameState(src.names || '', src.names2 || ''); nm = { names: st0.b.join(', '), names2: st0.s.join(', ') }; }
    else nm = F.namesFromPeople(src.people || []);
    var isDept = type === 'dept';
    /* 1225-50: 부서 교제록은 부서 이름 하나로 통일 — 기존 데이터의 deptName / meetingName 우선 호환, 없으면 org, 비어 있으면 '동행부' */
    var deptVal = isDept ? (String(src.deptName || '').trim() || String(src.meetingName || '').trim() || String(src.org || '').trim() || F.DEPT_DEFAULT) : (src.deptName || '');
    return {
      org: isDept ? deptVal : (src.org || src.title || F.defaultOrg(type)),
      meetingName: isDept ? deptVal : '',
      title: src.title || '',
      place: src.place || '',
      date: C.isYmd(src.date) ? src.date : C.today(),
      /* 1225-49: 부서 교제록은 부서별교제 고정 — 예전 meetType: '전체교제' 데이터도 자연스럽게 호환 */
      type: isDept ? '부서별교제' : (src.meetType === '부서별교제' ? '부서별교제' : '전체교제'),
      deptName: deptVal,
      speaker: src.speaker || '',
      topic: src.topic || '',
      design: src.design || 'clipboard',
      theme: src.theme || '',
      names: nm.names, names2: nm.names2,
      cap: src.cap || '',
      /* 1225-88: 옛 기록에 남은 자동 첫 줄(날짜·요일·제목)은 표시하지 않고 교제 내용만 보여 준다(DB 원본은 저장 전까지 그대로) */
      content: isDept ? F.pureRecordContent({ body: src.body || src.content || '', title: src.title || '' }) : (src.body || src.content || ''),
      pray: Array.isArray(src.pray) ? src.pray : [],
      /* 1225-50: 단체사진(작게 압축한 data URL 배열 · 최대 4장)은 함께 저장·복원한다(옛 기록은 빈 배열) */
      photos: Array.isArray(src.photos) ? src.photos.filter(function (u) { return typeof u === 'string' && u; }).slice(0, 4) : []
    };
  };
  /* 1225-49: 부서 교제록 통합 화면 열기 — 새 기록·수정·포스터 모두 이 한 화면 */
  F.openDeptUnified = function (id, preset) {
    preset = (preset && typeof preset === 'object' && !Array.isArray(preset)) ? preset : null;
    /* 임원/심방 폼에서 종류를 바꿔 들어온 경우 등 모달이 열려 있으면 먼저 닫는다 */
    var mr = C.$('modalRoot');
    if (mr && mr.querySelector && mr.querySelector('.modal-box')) { try { C.closeModal(); } catch (e) {} }
    var seed = preset ? {
      date: preset.date, title: preset.title, place: preset.place, body: preset.body,
      people: preset.people, eventId: preset.eventId || null
    } : null;
    F.openPoster({ id: id || null, type: 'dept', seed: seed });
  };
  F.openPoster = function (arg) {
    if (!window.TGPoster) { C.toast('포스터 기능을 불러오지 못했습니다.', 'error'); return; }
    if (document.querySelector && document.querySelector('.fp-ov')) return;
    var draft = (arg && typeof arg === 'object') ? arg : null;
    var id = draft ? (draft.id || null) : arg;
    var orig = id ? (C.data.together_fellowship || {})[id] : null;
    if (id && !orig) { C.toast('교제록을 찾을 수 없습니다.', 'error'); return; }
    var type = orig ? orig.type : ((draft && draft.type) || C.ui.fellowshipType || 'dept');
    /* 1225-53: 포스터는 부서교제록(dept) 전용 — 임원교제·심방교제에서는 포스터 화면을 열지 않는다 */
    if (type !== 'dept') { C.toast('포스터는 부서교제록에서만 만들 수 있습니다.', 'info'); return; }
    var seed = draft && draft.seed ? draft.seed : null;
    /* 1225-63: 일정 연동(eventId) 없는 새 부서교제록 열기 차단 — 기존 기록 수정·열람은 그대로 */
    if (!id && !F.canCreateNew(seed)) { C.toast(F.NO_EVENT_MSG, 'info'); return; }
    var me = C.auth.me();
    var canSave = orig ? (C.auth.isOfficer() || !!(me && orig.authorKey === me.key)) : C.auth.isOfficer();
    var editMode = !!(draft && draft.editMode) || !orig;
    /* 1225-73: 기존 기록은 수정 권한이 있고 잠금을 잡은 뒤에만 편집 화면을 연다. 권한 없으면 읽기 전용으로 연다. */
    if (orig && C.editGuard && canSave && !C.editGuard.isHeld('fellowship:' + id) && !(draft && draft._lockHeld)) {
      F.startEdit('dept', id); return;
    }
    if (orig && !canSave) editMode = false;
    var unified = true;   /* 1225-49/53: 부서 교제록만 언제나 통합 포스터 화면 */
    var entry = F.posterEntry(type, orig, seed);
    var roster = F.peoplePoolFor(type).slice();
    function addRoster(list) {
      (list || []).forEach(function (n) { n = String(n || '').trim(); if (n && roster.indexOf(n) < 0) roster.push(n); });
    }
    addRoster(orig && orig.people); addRoster(seed && seed.people);
    var opt = {
      entry: entry, id: id || null, roster: roster,
      defaultOrg: F.defaultOrg(type), canSave: !!canSave, editMode: editMode,
      saveLabel: orig ? (editMode ? '수정 완료' : '💾 수정 저장') : '💾 교제록 저장',
      onSave: function (fields) { return F.savePoster(id || null, type, fields, seed, orig); },
      onSaved: function (savedId) {
        /* 폼의 「🖼 포스터」에서 넘어왔고 저장까지 했으면 폼을 닫고 임시저장을 지운다.
           포스터의 히스토리 되돌림(popstate)이 끝난 다음에 폼 모달을 닫아야
           모달의 히스토리도 한 번에 정리된다. */
        if (draft && F.form) {
          if (F.form.draftKey && C.lsDel) C.lsDel(F.form.draftKey);
          F.form = null;
          var closedForm = false;
          var closeForm = function () {
            if (closedForm) return; closedForm = true;
            window.removeEventListener('popstate', closeForm);
            if (C.closeModal) C.closeModal();
            F.renderCurrent();
          };
          window.addEventListener('popstate', closeForm);
          setTimeout(closeForm, 320);
        }
        if (savedId) F.open[savedId] = true;
        F.renderCurrent();
      }
    };
    if (unified) {
      opt.unifiedDept = true;
      opt.title = orig ? (editMode ? '✏️ 부서 교제록' : '부서 교제록') : '➕ 부서 교제록';
      opt.defaultOrg = F.DEPT_DEFAULT;
      opt.saveLabel = orig ? (editMode ? '수정 완료' : '💾 저장') : '💾 저장';
      opt.memberPool = F.peoplePool();
      opt.memberGenders = F.memberGenderMap(opt.memberPool);
      opt.attendanceFor = F.attendanceFor;   /* 1225-50: 같은 날짜 출석부 참석자 자동 연동 */
      var linkedEv = orig ? F.linkedEvent(Object.assign({ id: id }, orig))
        : ((seed && seed.eventId) ? F.linkedEvent({ id: null, eventId: seed.eventId }) : null);
      /* 1225-61: 부서교제 포스터 일정 연결 상태 — 해제·교체 가능(저장 시 저장된 교제록·일정 원본은 보존) */
      var rawEvId = orig ? String(orig.eventId || '') : '';
      var seedEvId = (!orig && seed && seed.eventId) ? String(seed.eventId) : '';
      var origLinkId = orig ? (linkedEv ? linkedEv.id : rawEvId) : '';
      var posterLink = {
        recordId: id || null, isNew: !id, canEdit: !!canSave,
        pendingId: orig ? origLinkId : seedEvId, origId: origLinkId, picking: false
      };
      F._posterLink = posterLink;
      opt.getEventId = function () { return posterLink.pendingId || ''; };
      opt.linkedEventId = posterLink.pendingId;
      opt.eventLinkHtml = F.posterLinkBoxHtml();
      opt.onClose = function (savedOk) {
        if (F._posterLink === posterLink) F._posterLink = null;
        if (!savedOk && orig && editMode && C.editGuard) { try { C.editGuard.release('fellowship:' + id); } catch (e0) {} }
      };
      /* 기도 부탁 자동완성에는 참석자로 적은 이름도 넣는다 */
      var nsx = F.nameState(entry.names, entry.names2);
      addRoster(nsx.b); addRoster(nsx.s);
    }
    window.TGPoster.open(opt);
  };
  F.savePoster = function (id, type, fields, seed, orig) {
    var me = C.auth.me();
    if (!me) return Promise.reject(new Error('로그인이 필요합니다.'));
    /* 1225-53: 포스터 저장은 부서교제록 전용 */
    if (type !== 'dept') return Promise.reject(new Error('포스터는 부서교제록에서만 저장할 수 있습니다.'));
    if (orig && !(C.auth.isOfficer() || orig.authorKey === me.key)) return Promise.reject(new Error('본인이 작성한 교제록만 수정할 수 있습니다.'));
    if (!orig && !C.auth.isOfficer()) return Promise.reject(new Error('교제록 작성·수정은 임원 이상만 할 수 있습니다.'));
    var dv = fields && fields.date;
    if (!C.isYmd(dv)) return Promise.reject(new Error('날짜를 선택하세요.'));
    var unified = true;
    var newEventId = String((fields && fields.eventId) || '');
    /* 1225-63: 새 부서교제록은 연결된 일정이 있어야만 저장 — 작성 중 연동 해제 후 저장도 차단 */
    if (!orig && !F.eventLinkValid((C.data.together_events || {})[newEventId])) return Promise.reject(new Error(F.NO_EVENT_MSG));
    var org = String(fields.org || '').trim();
    var seedPeople = seed && Array.isArray(seed.people) ? seed.people.slice() : [];
    var origPeople = orig && Array.isArray(orig.people) ? orig.people.slice() : [];
    var pray = (Array.isArray(fields.pray) ? fields.pray : []).filter(function (p) {
      return Array.isArray(p) && (String(p[0] || '').trim() || String(p[1] || '').trim());
    }).map(function (p) { return [String(p[0] || '').trim(), String(p[1] || '').trim()]; });
    /* 1225-50: 단체사진은 작게 압축된 data URL 배열 그대로 저장(수정 중 지우면 빈 배열로 덮어씀) — 최대 4장 */
    var photos = (Array.isArray(fields.photos) ? fields.photos : []).filter(function (u) { return typeof u === 'string' && u; }).slice(0, 4);
    var rec;
    if (unified) {
      /* 1225-49: 부서 교제록 — 부서별교제 고정 · people/names/names2 항상 일치 · 제목 비우면 자동
         1225-62: 제목·장소 입력칸 제거 — 저장 시 연결된 일정의 제목·장소를 자동 사용, 미연결이면 기본 제목(부서 이름 + 부서별교제) 유지 */
      var ns = F.nameState(fields.names, fields.names2);
      var orgFinal = org || (orig && (orig.deptName || orig.meetingName || orig.org)) || (seed && seed.title) || F.DEPT_DEFAULT;
      var linkEv62 = newEventId ? ((C.data.together_events || {})[newEventId]) : null;
      var linked62 = F.eventLinkValid(linkEv62);
      var titleFinal = linked62 ? String(linkEv62.title || '').trim() : '';
      if (!titleFinal) titleFinal = F.deptAutoTitle(orgFinal);
      var placeFinal = linked62 ? String(linkEv62.place || '').trim() : ((orig && orig.place) ? String(orig.place) : (seed && typeof seed.place === 'string' ? seed.place : ''));
      rec = {
        org: orgFinal,
        title: titleFinal,
        meetType: '부서별교제',
        deptName: orgFinal,
        meetingName: orgFinal,
        speaker: String(fields.speaker || '').trim(),
        topic: String(fields.topic || '').trim(),
        design: fields.design || 'clipboard',
        theme: fields.theme || '#E8B63A',
        names: ns.b.join(', '),
        names2: ns.s.join(', '),
        cap: String(fields.cap || '').trim(),
        pray: pray,
        date: dv,
        body: String(fields.content || ''),
        people: ns.b.concat(ns.s),
        place: placeFinal,
        photos: photos
      };
    } else {
      var title = org || (orig && orig.title) || (seed && seed.title) || F.defaultOrg(type);
      var merged = [];
      splitNames(fields.names).concat(splitNames(fields.names2)).forEach(function (n) { if (merged.indexOf(n) < 0) merged.push(n); });
      var people = merged.length ? merged : (seedPeople.length ? seedPeople : origPeople);
      rec = {
        org: org || title,
        meetType: fields.type === '부서별교제' ? '부서별교제' : '전체교제',
        deptName: fields.type === '부서별교제' ? String(fields.deptName || '') : '',
        speaker: String(fields.speaker || ''),
        topic: String(fields.topic || ''),
        design: fields.design || 'clipboard',
        theme: fields.theme || '#E8B63A',
        names: String(fields.names == null ? '' : fields.names),
        names2: String(fields.names2 == null ? '' : fields.names2),
        cap: String(fields.cap || ''),
        pray: pray,
        date: dv,
        title: title,
        body: String(fields.content || ''),
        people: people,
        photos: photos
      };
      if (seed && typeof seed.place === 'string') rec.place = seed.place;
    }
    return (async function () {
      if (orig) {
        var lockRef = 'fellowship:' + id;
        var base = Number(orig.updatedAt || 0);
        if (C.editGuard) {
          var lr = C.editGuard.isHeld(lockRef) ? { ok: true } : await C.editGuard.acquire(lockRef, { baseUpdatedAt: base });
          if (!lr || !lr.ok) {
            var le = new Error(lr && lr.lock ? C.editGuard.lockLabel(lr.lock) : '수정 잠금을 얻지 못했습니다.'); le.egCancel = true; throw le;
          }
          var prevRec = C.clone(orig);
          if (!fields || !fields.__egForce) {
            var cf = await C.editGuard.checkConflict(lockRef, base);
            if (cf.conflict) {
              var choice = await C.editGuard.promptConflict();
              if (choice === 'cancel') { var ce = new Error('cancel'); ce.egCancel = true; throw ce; }
              if (choice === 'reload') { await F.reloadAfterConflict(); var re = new Error('reload'); re.egCancel = true; throw re; }
              if (cf.remote) prevRec = C.clone(cf.remote);
            }
          }
          await C.editGuard.saveBackup(lockRef, prevRec, me);
        }
        rec.updatedAt = Date.now(); rec.updatedBy = me.name || me.id;
        /* 1225-61: 교제록 내용은 평탄 multi-path 키로 저장 — 일정 연결(eventId)은 아래 전용 평탄 PATCH */
        var flat = {};
        Object.keys(rec).forEach(function (k) { flat[id + '/' + k] = rec[k]; });
        await C.db.patch('together_fellowship', flat);
        if (C.history) await C.history.log('fellowship', id, 'update', rec.title || (prevRec && F.recordDisplayTitle(prevRec)) || '', prevRec, Object.assign({}, prevRec || {}, rec));
        var origLinked = F.linkedEvent(Object.assign({ id: id }, orig));
        var oldEventId = origLinked ? origLinked.id : String(orig.eventId || '');
        if (oldEventId !== newEventId) await F.applyEventLinkPatch(id, oldEventId, newEventId);
        /* 1225-62: 부서교제록에 적은 순수 교제내용 → 연결 일정 fellowshipNote 평탄 PATCH (부서교제만 양방향 연동) */
        if (newEventId) await F.syncRecordContentToEvent(rec, newEventId, 'dept');
        if (C.editGuard) { try { await C.editGuard.release(lockRef); } catch (e1) {} }
        C.toast('수정되었습니다.', 'success');
        return id;
      }
      rec.type = type; rec.author = me.name || me.id; rec.authorKey = me.key; rec.createdAt = Date.now();
      if (!unified && seed && seed.eventId) rec.eventId = seed.eventId;
      else if (newEventId) rec.eventId = newEventId;
      var key = await C.db.post('together_fellowship', rec);
      if (key && C.history) await C.history.log('fellowship', key, 'create', rec.title || '', null, rec);
      if (rec.eventId && key) {
        await F.writeEventFellowship(rec.eventId, key);
        await F.syncRecordContentToEvent(rec, rec.eventId, 'dept');
      }
      if (unified && fields.alsoEvent && !rec.eventId && key) {
        try {
          var evTypes = (C.events && C.events.types) ? C.events.types() : [];
          var etid = String(fields.eventTypeId || '');
          if (etid && !evTypes.some(function (t) { return t.id === etid; })) etid = evTypes.length ? evTypes[0].id : '';
          await C.db.post('together_events', {
            title: rec.title, typeId: etid, start: dv, end: '', time: '', place: rec.place, note: C.rich.toText(rec.body || ''),
            checklist: [], repeat: '', repeatUntil: '',
            author: me.name || me.id, authorKey: me.key, createdAt: Date.now(), fellowshipId: key
          });
          C.toast('교제록과 일정이 함께 저장되었습니다.', 'success');
          return key;
        } catch (err) {
          C.toast('교제록은 저장됐지만 일정 동시 등록에 실패했습니다. 교제록 카드에서 일정을 따로 등록할 수 있습니다.', 'error');
          return key;
        }
      }
      C.toast('교제록이 저장되었습니다.', 'success');
      return key;
    })();
  };
  /* 폼 모달의 「🖼 포스터」: 지금 적은 값 그대로 포스터를 연다(폼은 그대로 두어 닫으면 이어서 작성) */
  /* 1225-53: 폼 모달의 「🖼 포스터」 버튼 제거 — 부서교제록은 통합 포스터 화면(openDeptUnified)을 바로 연다.
     임원교제·심방교제에는 포스터 기능이 없다. */
  F.posterFromForm = function () {
    /* 부서교제록 통합 화면에서만 쓰며, 폼 모달 경로(officer/visit)에서는 아무것도 하지 않는다 */
    if (!F.form || F.form.type !== 'dept') return;
    var seed = {
      date: C.val('fDate'), title: C.val('fTitle'), place: C.val('fPlace'), body: F.bodyVal(),
      people: (F.form.people || []).slice(), eventId: F.form.eventId || null
    };
    F.saveDraft();
    F.openPoster({ id: F.form.id || null, type: 'dept', seed: seed });
  };

  /* ---------- 1225-49 → 1225-50 → 1225-51: 월간교제록 (일정 옆 탭 · together_meta/monthly_fellowship · A4 1장 인쇄) ----------
     · 지난 달/이번 달 부서교제(동행부 교제 일정 + 부서 교제록) · 부서심방(동행부 심방 일정 + 심방 교제록) ·
       이번 달 임원교제(달력의 동행부 임원 일정만 — 임원교제록은 끌어오지 않음, 1225-59 정정)를 날짜순 「M/D (요일) 제목/이름」으로 끌어와
       다섯 칸 모두 수정 가능한 textarea(fmPrevDept/fmPrevVisit/fmCurDept/fmCurVisit/fmCurOfficer)에 채운다.
     · 저장해 둔 글이 비어 있을 때만 자동으로 채우고, 저장된 글이 있으면 그대로 유지.
       「↻ 달력에서 다시 불러오기」로 5개 칸을 최신 달력·교제록 기준으로 다시 채울 수 있다(덮어쓰기 확인).
     · 회수 표기(N회 진행/계획)는 각 textarea의 비어 있지 않은 줄 수와 실시간 연동.
     · 달력은 일요일 시작 주차 표(주차 | 일~토): 동행부 일정 + 교제록 — 부서심방 빨강 굵게(#dc2626) · 임원교제 파랑(#1d4ed8) · 부서교제(기존 색 #9a3412).
     · 열람 전원 · 저장/다시 불러오기는 오너/관리자/임원. */
  F.MONTHLY_PATH = 'together_meta/monthly_fellowship';
  F.monthlyYm = '';
  F.monthlyEdit = null;
  function fmPad(n) { return (n < 10 ? '0' : '') + n; }
  function fmYmd(dt) { return dt.getFullYear() + '-' + fmPad(dt.getMonth() + 1) + '-' + fmPad(dt.getDate()); }
  function fmNextDay(ds) { var y = +ds.slice(0, 4), m = +ds.slice(5, 7) - 1, d = +ds.slice(8, 10); var dt = new Date(y, m, d); dt.setDate(dt.getDate() + 1); return fmYmd(dt); }
  function fmValidYm(ym) { return /^\d{4}-(0[1-9]|1[0-2])$/.test(String(ym || '')); }
  F.monthlyCurrentYm = function () { var t = C.today(); return C.isYmd(t) ? t.slice(0, 7) : new Date().toISOString().slice(0, 7); };
  F.monthlyYmGet = function () { return fmValidYm(F.monthlyYm) ? F.monthlyYm : F.monthlyCurrentYm(); };
  F.monthShift = function (ym, d) {
    var y = +String(ym).slice(0, 4), m = +String(ym).slice(5, 7) - 1 + (d || 0);
    var dt = new Date(y, m, 1);
    return dt.getFullYear() + '-' + fmPad(dt.getMonth() + 1);
  };
  F.setMonthlyYm = function (ym) { if (fmValidYm(ym)) { F.monthlyYm = ym; F.render(C.$('app')); } };
  F.shiftMonthly = function (d) { F.monthlyYm = F.monthShift(F.monthlyYmGet(), d); F.render(C.$('app')); };
  F.monthlyMeta = function (ym) {
    var meta = (C.data && C.data.together_meta) || {};
    var mf = (meta.monthly_fellowship && typeof meta.monthly_fellowship === 'object') ? meta.monthly_fellowship : {};
    var rec = mf[ym];
    return (rec && typeof rec === 'object' && !Array.isArray(rec)) ? rec : {};
  };
  F._fmByYm = function (list, ym) { return (list || []).filter(function (e) { return String(e.date || '').slice(0, 7) === ym; }); };
  F._fmMd = function (date) {
    if (!C.isYmd(date)) return '';
    var y = +date.slice(0, 4), m = +date.slice(5, 7), d = +date.slice(8, 10);
    return m + '/' + d + ' (' + ['일', '월', '화', '수', '목', '금', '토'][new Date(y, m - 1, d).getDay()] + ')';
  };
  /* 1225-54: 교제록 body 에서 실제 내용만 뽑는다 — 포스터 교제 내용 첫 줄에 자동으로 들어간
     「YYYY년 M월 D일 (요일) 제목」 헤더 줄은 내용이 아니므로 떼어 낸다. 주제(topic)가 있으면 주제 우선. */
  F.deptAutoHeaderRe = /^\d{4}년\s*\d{1,2}월\s*\d{1,2}일\s*\([일월화수목금토]\)/;
  /* 1225-61: 교제록 body 에서 순수 「교제내용」만 뽑는다 — 자동 첫 줄(날짜·요일·제목)과 제목 반복 줄 제거.
     일정 fellowshipNote ↔ 교제록 body 양방향 연동·월간교제록 표시가 같은 기준을 쓴다. */
  F.pureRecordContent = function (e, ev) {
    if (!e) return '';
    var raw = e.body || e.content || '';
    /* 1225-92: 리치 HTML 본문은 서식을 유지한 채 sanitize 해서 그대로 돌려준다(옛 자동 첫 줄은 평문에만 있다) */
    if (C.rich.isRich(raw)) {
      var rh = C.rich.sanitize(raw);
      return C.rich.toText(rh).trim() ? rh : '';
    }
    var body = String(raw).replace(/\r\n?/g, '\n');
    if (!body.trim()) return '';
    var lines = body.split('\n');
    while (lines.length && !lines[0].trim()) lines.shift();
    if (lines.length && F.deptAutoHeaderRe.test(lines[0].trim())) {
      lines.shift();
      while (lines.length && !lines[0].trim()) lines.shift();
    }
    var names = [];
    function addName(s) { s = String(s || '').trim(); if (s && names.indexOf(s) < 0) names.push(s); }
    addName(e.title); addName(e.officerType); addName(ev && ev.title);
    if (lines.length && names.indexOf(lines[0].trim()) >= 0) {
      lines.shift();
      while (lines.length && !lines[0].trim()) lines.shift();
    }
    while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
    return lines.join('\n').trim();
  };
  /* 1225-92: 순수 교제내용의 깔끔한 평문 — 일정 fellowshipNote·월간교제록·공유 문구용 */
  F.pureRecordText = function (e, ev) {
    return C.rich.toText(F.pureRecordContent(e, ev)).replace(/\r\n?/g, '\n').trim();
  };
  F.oneLineContent = function (s, max) {
    var t = String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
    max = max || 0;
    return (max && t.length > max) ? t.slice(0, max) + '…' : t;
  };
  /* 1225-61: 일정에 연결된 교제록 — eventId 일치(또는 일정.fellowshipId) · 월간교제록·교제내용 연동 공용 */
  F.linkedRecordForEvent = function (ev, type) {
    if (!ev) return null;
    var list = C.data.together_fellowship || {};
    if (ev.id) {
      for (var k in list) {
        if (!Object.prototype.hasOwnProperty.call(list, k)) continue;
        var f = list[k];
        if (!f || typeof f !== 'object' || Array.isArray(f)) continue;
        if (type && f.type !== type) continue;
        if (f.eventId === ev.id) return Object.assign({ id: k }, f);
      }
    }
    if (ev.fellowshipId) {
      var f2 = list[ev.fellowshipId];
      if (f2 && typeof f2 === 'object' && !Array.isArray(f2) && (!type || f2.type === type)) return Object.assign({ id: ev.fellowshipId }, f2);
    }
    return null;
  };
  /* 1225-61 → 1225-62: 교제록 저장/수정 → 연결 일정 fellowshipNote 평탄 PATCH (eventId/fellowshipNote 만 · 값이 다를 때 1회)
     · 일정 ↔ 교제록 본문 양방향 자동 연동은 부서교제(dept)에만 적용 — 임원·심방은 아무것도 쓰지 않는다 */
  F.syncRecordContentToEvent = async function (rec, eventId, type) {
    if (!rec || !eventId) return false;
    var tp = String(type || rec.type || 'dept');
    if (tp !== 'dept') return false;
    var ev = (C.data.together_events || {})[eventId];
    if (!F.eventLinkValid(ev)) return false;
    /* 1225-88: 교제록 body ↔ 일정 fellowshipNote 는 항상 같은 값 — 비우면 일정 교제내용도 비운다.
       기존 기록에 남은 옛 자동 첫 줄(날짜·요일·제목)은 pureRecordContent 로 안전하게 떼어 낸다. */
    var pure = F.pureRecordText(rec, ev);
    var cur = String(ev.fellowshipNote || '').replace(/\r\n?/g, '\n').trim();
    if (cur === pure) return false;
    var p = {}; p[eventId + '/fellowshipNote'] = pure;
    await C.db.patch('together_events', p);
    return true;
  };
  F.deptBodyText = function (e, max) {
    var topic = String((e && e.topic) || '').trim();
    if (topic) return topic;
    var body = C.rich.toText(String((e && (e.body || e.content)) || '')).replace(/\r\n?/g, '\n');
    if (!body.trim()) return '';
    var lines = body.split('\n').map(function (s) { return s.trim(); });
    while (lines.length && !lines[0]) lines.shift();
    if (lines.length && F.deptAutoHeaderRe.test(lines[0])) {
      lines.shift();
      while (lines.length && !lines[0]) lines.shift();
      /* 헤더 아래에 교제록 제목만 남은 줄이 있으면 그것도 중복이므로 빠진다 */
      var tt = String((e && (e.title || e.org)) || '').trim();
      if (tt && lines.length && lines[0] === tt) lines.shift();
    }
    var text = lines.join(' ').replace(/\s+/g, ' ').trim();
    max = max || 60;
    return text.length > max ? text.slice(0, max) + '…' : text;
  };
  /* 부서교제 한 줄(교제록만 있을 때): 제목 + "주제" 또는 제목 — 내용 요약 */
  F.deptRecLine = function (e) {
    var t = String((e && (e.title || e.org)) || '').trim() || F.deptAutoTitle(e && e.org);
    var topic = String((e && e.topic) || '').trim();
    if (topic) return t + ' "' + topic + '"';
    var body = F.deptBodyText(e);
    return body ? t + ' — ' + body : t;
  };
  /* ---------------- 1225-94: 심방일정 ↔ 부서원 체크 연동 헬퍼 ----------------
     · F.visitRoster(): 활성 부서원 [{ id, name: '이름b'|'이름s', plain: '이름' }] (출석부 순서 · b/s 표시명은 A.displayName 재사용)
     · F.visitMemberIdsOf(ev): 일정에 체크된 부서원 id 배열 — ev.visitMemberIds 우선, 없으면(기존 데이터 호환) 제목의 부서원 이름에서 역추적
     · F.visitMemberNamesOf(ev): 체크된 부서원 표시명 배열 ['박인혜s', '손탁안b'] (로스터 순서) */
  F.visitRoster = function () {
    var mem = (C.data && C.data.together_members) || {}, list = [];
    for (var k in mem) {
      if (!Object.prototype.hasOwnProperty.call(mem, k)) continue;
      var m = mem[k]; if (!m || typeof m !== 'object' || m.active === false || !m.name) continue;
      list.push(Object.assign({ id: k }, m));
    }
    if (C.attendance && C.attendance.sortByOrder) list = C.attendance.sortByOrder(list);
    return list.map(function (m) {
      var dn = (C.attendance && C.attendance.displayName) ? C.attendance.displayName(m) : String(m.name || '');
      return { id: m.id, name: String(dn || '').trim(), plain: String(m.name || '').trim() };
    }).filter(function (r) { return !!r.name; });
  };
  F.visitRosterIndex = function (roster) {
    var byId = {}, byName = {};
    (roster || F.visitRoster()).forEach(function (r) { byId[r.id] = r; byName[r.name] = r; if (r.plain) byName[r.plain] = r; });
    return { byId: byId, byName: byName };
  };
  F.visitMemberIdsOf = function (ev) {
    if (!ev || typeof ev !== 'object') return [];
    var roster = F.visitRoster(), out = [];
    if (Array.isArray(ev.visitMemberIds)) {
      roster.forEach(function (r) { if (ev.visitMemberIds.indexOf(r.id) >= 0) out.push(r.id); });
      return out;
    }
    /* 기존 데이터 호환: visitMemberIds 가 없는 심방일정은 제목의 부서원 이름 토큰에서 추정 */
    var toks = String(ev.title || '').split(/[\s()（）\[\]{}·,，、/]+/);
    roster.forEach(function (r) {
      if (toks.indexOf(r.name) >= 0 || (r.plain && toks.indexOf(r.plain) >= 0)) out.push(r.id);
    });
    return out;
  };
  F.visitMemberNamesOf = function (ev) {
    var ids = F.visitMemberIdsOf(ev);
    if (!ids.length) return [];
    var idx = F.visitRosterIndex(), out = [];
    ids.forEach(function (id) { if (idx.byId[id] && out.indexOf(idx.byId[id].name) < 0) out.push(idx.byId[id].name); });
    return out;
  };
  F.visitPersonNames = function (e) {
    var out = [];
    if (e && Array.isArray(e.people)) e.people.forEach(function (p) {
      p = String(p || '').trim(); if (!p) return;
      var dn = memberDisplay(p); if (out.indexOf(dn) < 0) out.push(dn);
    });
    if (!out.length && e && (typeof e.names === 'string' || typeof e.names2 === 'string')) {
      var ns = F.nameState(e.names, e.names2); out = ns.b.concat(ns.s);
    }
    /* 1225-94: 대상자가 비어 있으면 연결된 심방일정에 체크된 부서원을 대상자로 (일정이 최우선 · DB 무수정) */
    if (!out.length && e && e.eventId) {
      var lev = (C.data.together_events || {})[e.eventId];
      if (lev && typeof lev === 'object') out = F.visitMemberNamesOf(lev);
    }
    return out;
  };
  F.visitRecLine = function (e) { var ns = F.visitPersonNames(e); return ns.length ? ns.join(', ') + ' 심방' : String((e && e.title) || '심방').trim(); };
  F.isTogetherEvent = function (ev) {
    var t = (C.events && C.events.typeOf) ? C.events.typeOf(ev) : { id: (ev && ev.typeId) || '', name: '' };
    return t.id === 'together' || t.name === '동행부';
  };
  /* 1225-51: 동행부 일정 판별 — '임원' 포함 → 임원교제 · '심방' 포함 → 부서심방 · 심방·임원이 아닌 '교제' 포함 → 부서교제 */
  F.isOfficerWord = function (s) { return /임원/.test(String(s || '')); };
  F.isOfficerTitle = function (s) { return F.isOfficerWord(s); };
  F.isDeptWord = function (s) { return /교제/.test(String(s || '')); };
  /* 1225-50: 부서심방 판별 — 동행부 분류 일정의 제목 또는 내용(note)에 '심방'이라는 단어가 들어가면 부서심방 일정 */
  F.isVisitWord = function (s) { return /심방/.test(String(s || '')); };
  /* 1225-58: 일정 → 교제록 3종 공용 분류기 — events.js 자동 등록·수정 동기화와 월간교제 집계가 같은 규칙을 쓴다.
     · 동행부 태그(typeId==='together' 또는 이름 '동행부') 일정만 대상 (교회·청년회·전국 등 일반 일정 제외)
     · 우선순위: 심방 > 임원교제 > 부서교제 (제목·메모 note/body 기준 · 1225-51 규칙 그대로)
     · 임원교제는 제목·메모의 임원교제 종류 이름/키워드(청년전체·부서장·동행부)로 officerTypeId·officerType 추론, 기본은 첫 번째(동행부)
     반환: { type:'visit' } | { type:'officer', officerTypeId, officerType, officerTypeRecord } | { type:'dept' } | null */
  F.officerTypeForEvent = function (ev) {
    var list = F.officerTypes();
    var text = String((ev && ev.title) || '') + ' ' + String((ev && ev.note) || '') + ' ' + String((ev && ev.body) || '') + ' ' + String((ev && ev.fellowshipNote) || '');
    var squash = text.replace(/\s+/g, '');
    var i, tp, key;
    for (i = 0; i < list.length; i++) {
      tp = list[i];
      if (squash.indexOf(String(tp.name).replace(/\s+/g, '')) >= 0) return tp;
    }
    for (i = 0; i < list.length; i++) {
      tp = list[i];
      key = String(tp.name).replace(/임원\s*교제/g, '').replace(/\s+/g, '');
      if (key && key.length >= 2 && squash.indexOf(key) >= 0) return tp;
    }
    var byId = F.officerTypeById(F.officerTypeIdFromTitle(text));
    if (byId) return byId;
    return F.officerTypeById(F.officerDefaultId()) || list[0];
  };
  /* 1225-60: 일정 머리말 칩 — 부서교제 / 임원교제 / 부서심방 (없음 = '')
     · F.eventPrefixKind(ev): ev.fellowshipKind(또는 fellowshipPrefix) 'dept'|'officer'|'visit' 우선
     · F.parseEventTitle(ev): { kind, extra } — 수정 폼에서 머리말 칩과 추가글 칸으로 안전하게 나눔(기존 제목 깨뜨리지 않음)
     · F.composeEventTitle(kind, extra): '<머리말> <추가글>' (추가글이 비면 머리말만) */
  F.EV_PREFIXES = [
    { kind: 'dept', word: '부서교제' },
    { kind: 'officer', word: '임원교제' },
    { kind: 'visit', word: '부서심방' }
  ];
  F.eventPrefixWord = function (kind) {
    for (var i = 0; i < F.EV_PREFIXES.length; i++) if (F.EV_PREFIXES[i].kind === kind) return F.EV_PREFIXES[i].word;
    return '';
  };
  F.eventPrefixKind = function (ev) {
    var k = ev ? (ev.fellowshipKind || ev.fellowshipPrefix || '') : '';
    return (k === 'dept' || k === 'officer' || k === 'visit') ? k : '';
  };
  /* 1225-64: 추가글 바깥 괄호 1겹 제거 — '(동계준비)' → '동계준비' · '((x))' → 'x'
     짝이 안 맞으면('(a) (b)' 등) 그대로 둔다 */
  F.stripEventExtraParens = function (s) {
    var x = String(s == null ? '' : s).trim();
    while (x.length >= 2) {
      var open = x.charAt(0), close = x.charAt(x.length - 1);
      if (!((open === '(' && close === ')') || (open === '（' && close === '）'))) break;
      var depth = 0, ok = true;
      for (var i = 0; i < x.length; i++) {
        var ch = x.charAt(i);
        if (ch === '(' || ch === '（') depth++;
        else if (ch === ')' || ch === '）') { depth--; if (depth <= 0 && i < x.length - 1) { ok = false; break; } }
        if (depth < 0) { ok = false; break; }
      }
      if (!ok || depth !== 0) break;
      x = x.slice(1, -1).trim();
    }
    return x;
  };
  /* 1225-64: 머리말 + 추가글 → '<머리말> (<추가글>)' 괄호 형식 (추가글 비면 머리말만)
     · 추가글에 이미 바깥 괄호를 적었으면 1겹만: '(동계준비)' → '임원교제 (동계준비)'
     · 추가글에 머리말을 또 적었으면 중복 제거: '부서심방 김OO' → '부서심방 (김OO)' */
  F.composeEventTitle = function (kind, extra) {
    var w = F.eventPrefixWord(kind);
    var x = String(extra == null ? '' : extra).trim();
    if (!w) return x;
    if (!x) return w;
    if (x.indexOf(w) === 0) {
      var after = x.slice(w.length);
      if (!after.trim()) return w;
      if (/^[\s(（]/.test(after)) x = after.trim();
    }
    x = F.stripEventExtraParens(x);
    if (!x || x === w) return w;
    return w + ' (' + x + ')';
  };
  /* 1225-64: 제목에서 머리말의 종류·추가글을 안전하게 분리
     · 새 괄호 형식 '임원교제 (동계준비)' · 기존 공백 형식 '임원교제 동계준비' · 붙여쓴 '임원교제(최)' 모두
       { kind: 'officer', extra: '동계준비' | '최' } 로 분리
     · 인자는 { title, fellowshipKind } 객체 또는 (title 문자열, kind 문자열) 둘 다 허용 */
  F.parseEventTitle = function (evOrTitle, kindArg) {
    var title, kind = '';
    if (evOrTitle && typeof evOrTitle === 'object') {
      title = String(evOrTitle.title == null ? '' : evOrTitle.title).trim();
      kind = F.eventPrefixKind(evOrTitle);
    } else {
      title = String(evOrTitle == null ? '' : evOrTitle).trim();
      kind = (kindArg === 'dept' || kindArg === 'officer' || kindArg === 'visit') ? kindArg : '';
    }
    var prefixKind = '', rest = title;
    for (var i = 0; i < F.EV_PREFIXES.length; i++) {
      var p = F.EV_PREFIXES[i];
      if (title.indexOf(p.word) === 0) { prefixKind = p.kind; rest = title.slice(p.word.length); break; }
    }
    if (!kind && prefixKind) kind = prefixKind;
    if (!kind) return { kind: '', extra: title };
    var w = F.eventPrefixWord(kind);
    if (w) {
      if (prefixKind === kind) { /* rest 는 이미 머리말 뒤 */ }
      else if (title.indexOf(w) === 0) rest = title.slice(w.length);
      else rest = title;
    } else rest = title;
    rest = F.stripEventExtraParens(rest);
    return { kind: kind, extra: rest };
  };
  /* 1225-64: 일정 제목 표시용 정규화 — 머리말로 시작하면 '머리말 (추가글)' 괄호 형식으로 (교제내용 제외) */
  F.eventPrefixTitle = function (evOrTitle) {
    var title = (evOrTitle && typeof evOrTitle === 'object') ? evOrTitle.title : evOrTitle;
    var raw = String(title == null ? '' : title).trim();
    if (!raw) return '';
    var p = F.parseEventTitle({ title: raw });
    if (!p.kind) return raw;
    return F.composeEventTitle(p.kind, p.extra);
  };
  /* 1225-64 → 1225-67: 일정 제목 표시 대표 헬퍼 — E.displayTitle(ev) 우선(머리말 (추가글)만 · 교제 내용 미표시), 없으면 머리말 정규화 */
  F.eventDisplayTitle = function (ev) {
    if (C.events && C.events.displayTitle) return C.events.displayTitle(ev);
    return F.eventPrefixTitle(ev) || '(제목 없음)';
  };
  /* 1225-64: 교제록 카드·선택 목록의 기록 제목 표시 — 머리말로 시작하면 괄호 형식으로 정규화(원본 e.title 불변) */
  F.recordDisplayTitle = function (e) {
    var title = (e && typeof e === 'object') ? e.title : e;
    var norm = F.eventPrefixTitle(title);
    return norm || '(제목 없음)';
  };
  F.classifyEvent = function (ev) {
    if (!ev || typeof ev !== 'object') return null;
    /* 1225-60: 머리말 칩으로 명시한 fellowshipKind 는 일정 태그(동행부·청년회 등)와 무관하게 최우선 분류 */
    var fk = F.eventPrefixKind(ev);
    if (fk === 'visit') return { type: 'visit' };
    if (fk === 'officer') {
      var recFk = F.officerTypeForEvent(ev);
      return { type: 'officer', officerTypeId: recFk.id, officerType: recFk.name, officerTypeRecord: recFk };
    }
    if (fk === 'dept') return { type: 'dept' };
    /* 이하 기존 규칙 그대로: 동행부 태그 + 제목·메모 키워드(기존 데이터 100% 호환) */
    if (!F.isTogetherEvent(ev)) return null;
    if (F.isVisitWord(ev.title) || F.isVisitWord(ev.note) || F.isVisitWord(ev.body) || F.isVisitWord(ev.fellowshipNote)) return { type: 'visit' };
    if (F.isOfficerWord(ev.title) || F.isOfficerWord(ev.note) || F.isOfficerWord(ev.body) || F.isOfficerWord(ev.fellowshipNote)) {
      var rec = F.officerTypeForEvent(ev);
      return { type: 'officer', officerTypeId: rec.id, officerType: rec.name, officerTypeRecord: rec };
    }
    if (F.isDeptWord(ev.title) || F.isDeptWord(ev.note) || F.isDeptWord(ev.body) || F.isDeptWord(ev.fellowshipNote)) return { type: 'dept' };
    return null;
  };
  F.isVisitEvent = function (ev) { var c = F.classifyEvent(ev); return !!c && c.type === 'visit'; };
  F.isOfficerEvent = function (ev) { var c = F.classifyEvent(ev); return !!c && c.type === 'officer'; };
  F.isDeptEvent = function (ev) { var c = F.classifyEvent(ev); return !!c && c.type === 'dept'; };
  F._fmNormTitle = function (s) { return String(s || '').replace(/\s+/g, '').toLowerCase(); };

  /* ---------------- 1225-58: 일정 ↔ 교제록 자동 등록·연동 ----------------
     · 새 일정 저장 → 분류에 맞는 교제록(dept/officer/visit)에 eventId 로 연결된 기록 자동 생성(본문·참석자·사진은 빈 기본값)
     · 일정 수정 → 이미 연결된 교제록은 date·title·place·updatedAt·updatedBy 만 평탄 multi-path PATCH 로 동기화
       (body·people·photos·officerType 등 사용자가 쓴 내용은 절대 덮어쓰지 않는다)
     · 기존 미연결 일정은 「📅 달력 일정 불러오기」로 중복 없이 1회 동기화 — 같은 date+title 기록이 있으면 새로 만들지 않고 eventId 만 연결
     · 일정 삭제 → 교제록은 지우지 않는다(eventId 연결만 안전하게 해제) */
  /* 1225-58(추가) → 1225-88: 일정 교제내용(fellowshipNote)을 교제록 본문 기본값으로 — 일정이 최우선
     · 부서교제(dept): 일정 교제내용 원문 그대로 (날짜·요일·제목 첫 줄을 자동으로 붙이지 않는다 · 1225-88)
     · 임원·심방(officer/visit): `제목` + (교제내용 있으면) `\n교제내용` — 교제내용이 비면 제목만 */
  F.autoBodyForEvent = function (ev, type) {
    if (!ev) return '';
    var title = String(ev.title || '').trim();
    var fn = String(ev.fellowshipNote || '').replace(/\r\n?/g, '\n').trim();
    if (type === 'dept') return fn;
    if (!title && !fn) return '';
    if (!fn) return title;
    return title ? (title + '\n' + fn) : fn;
  };
  F.autoRecordForEvent = function (ev, cls, me) {
    /* 1225-94: 심방일정이면 체크된 부서원을 심방교제록 「심방 대상자(people)」로 자동 채운다 */
    var visitNames = (cls && cls.type === 'visit' && ev) ? F.visitMemberNamesOf(ev) : [];
    var rec = {
      type: cls.type, date: ev.start, title: String(ev.title || ''), place: String(ev.place || ''),
      body: F.autoBodyForEvent(ev, cls.type), people: visitNames, photos: [],
      author: (me && (me.name || me.id)) || '', authorKey: (me && me.key) || '',
      createdAt: Date.now(), eventId: ev.id || ''
    };
    if (cls.type === 'officer') {
      rec.officerTypeId = cls.officerTypeId || F.officerDefaultId();
      rec.officerType = cls.officerType || F.officerTypeOf({ officerTypeId: rec.officerTypeId });
    }
    return rec;
  };
  /* 새 일정 저장 직후 호출 — 분류에 해당하면 교제록 자동 생성(eventId 연결) + 일정에 fellowshipId 되연결(양방향 일관). 해당 없으면 null */
  F.createAutoRecordForEvent = async function (ev, cls, me) {
    if (!ev || !ev.id) return null;
    cls = cls || F.classifyEvent(ev);
    if (!cls) return null;
    me = me || C.auth.me() || {};
    var autoRec = F.autoRecordForEvent(ev, cls, me);
    var fid = await C.db.post('together_fellowship', autoRec);
    if (fid) {
      if (C.history) await C.history.log('fellowship', fid, 'create', autoRec.title || ev.title || '', null, autoRec);
      /* 1225-74: 교제록은 일정이 기준 — 일정.fellowshipId 도 같은 값으로 평탄 PATCH (한쪽만 쓰는 연결 방지) */
      try { var ep = {}; ep[ev.id + '/fellowshipId'] = fid; await C.db.patch('together_events', ep); } catch (err) {}
    }
    return fid ? { fid: fid, type: cls.type } : null;
  };
  /* 사용자가 쓴 내용이 하나도 없는 빈 교제록인지 — 다른 분류로 바꿀 때 빈 기록만 허용 */
  F.isEmptyRecord = function (e) {
    if (!e) return true;
    if (String(e.body || '').trim() || String(e.content || '').trim() || String(e.topic || '').trim() || String(e.cap || '').trim() || String(e.speaker || '').trim()) return false;
    if (Array.isArray(e.people) && e.people.some(function (p) { return String(p || '').trim(); })) return false;
    if (F.entryPhotos(e).length) return false;
    if (Array.isArray(e.pray) && e.pray.some(function (p) { return Array.isArray(p) && (String(p[0] || '').trim() || String(p[1] || '').trim()); })) return false;
    return true;
  };
  /* 사람이 따로 적은 내용(참석자·사진·주제 등)이 있는지 — 자동 본문만 있는 빈 기록 판별용 */
  F.hasExtraContent = function (e) {
    if (!e) return false;
    if (String(e.topic || '').trim() || String(e.cap || '').trim() || String(e.speaker || '').trim()) return true;
    if (String(e.content || '').trim()) return true;
    if (String(e.names || '').trim() || String(e.names2 || '').trim()) return true;
    if (Array.isArray(e.people) && e.people.some(function (p) { return String(p || '').trim(); })) return true;
    if (F.entryPhotos(e).length) return true;
    if (Array.isArray(e.pray) && e.pray.some(function (p) { return Array.isArray(p) && (String(p[0] || '').trim() || String(p[1] || '').trim()); })) return true;
    return false;
  };
  /* 1225-61: 일정 수정 → 연결 교제록 동기화 — 평탄 multi-path PATCH.
     · date·title·place·updatedAt·updatedBy 를 맞추고,
     · 일정 fellowshipNote 가 바뀌면 연결 교제록 body 도 새 일정 기준(부서=포스터 자동 첫 줄+교제내용 / 임원·심방=제목+교제내용)으로 맞춘다.
     · fellowshipNote 가 그대로면 본문이 비어 있거나 직전 자동 본문(prevEv 기준)일 때만 날짜·제목 변화를 따라 갱신 — 직접 쓴 본문은 유지.
     · people·photos·officerType(수동 변경)은 절대 건드리지 않는다.
     분류가 바뀌었고 자동 본문 외에 사람이 쓴 내용이 없을 때만 type(·officerType) 전환, 있으면 kept=true */
  F.syncLinkedRecord = async function (linked, ev, me, prevEv) {
    if (!linked || !linked.id) return null;
    me = me || C.auth.me() || {};
    var fid = linked.id, patches = {};
    function normB(s) { return String(s == null ? '' : s).replace(/\r\n?/g, '\n').trim(); }
    var prevAuto = prevEv ? F.autoBodyForEvent(prevEv, linked.type) : '';
    var curBody = normB(linked.body);
    /* 1225-88: 옛 자동 본문(「YYYY년 … (요일) 제목」 첫 줄이 붙은 body)도 자동 본문으로 보고 일정을 저장할 때 교제내용 원문으로 맞춘다 */
    var isLegacyAuto = !!prevEv && !!curBody && F.deptAutoHeaderRe.test(curBody) && normB(F.pureRecordContent(linked, prevEv)) === normB(prevAuto);
    var isAutoBody = !curBody || (!!prevAuto && curBody === normB(prevAuto)) || isLegacyAuto;
    patches[fid + '/date'] = ev.start || '';
    patches[fid + '/title'] = String(ev.title || '');
    patches[fid + '/place'] = String(ev.place || '');
    patches[fid + '/updatedAt'] = Date.now();
    patches[fid + '/updatedBy'] = (me.name || me.id || '');
    var cls = F.classifyEvent(ev);
    var changedTo = '', kept = false, targetType = linked.type;
    if (cls && cls.type && cls.type !== linked.type) {
      /* 1225-94: 심방일정 자동 채움(people)은 사용자가 쓴 내용으로 치지 않는다 — 종류 전환이 막히지 않게 */
      var extraContent = F.hasExtraContent(linked);
      if (extraContent && linked.type === 'visit' && prevEv) {
        var pvNames = F.visitMemberNamesOf(prevEv);
        var lpCur = F.dedupePeople(linked.people || []);
        if (lpCur.length && lpCur.every(function (p) { return pvNames.indexOf(F.canonName(p)) >= 0; })) extraContent = false;
      }
      if (isAutoBody && !extraContent) {
        patches[fid + '/type'] = cls.type;
        if (cls.type === 'officer') {
          patches[fid + '/officerTypeId'] = cls.officerTypeId;
          patches[fid + '/officerType'] = cls.officerType;
        } else {
          patches[fid + '/officerTypeId'] = null;
          patches[fid + '/officerType'] = null;
        }
        changedTo = cls.type; targetType = cls.type;
      } else kept = true;
    }
    var nextAuto = F.autoBodyForEvent(ev, targetType);
    var noteChanged = !!prevEv && normB(prevEv.fellowshipNote) !== normB(ev.fellowshipNote);
    var bodyKept = false;
    /* 1225-62: 일정 ↔ 교제록 본문 자동 연동은 부서교제(dept)만 — 임원·심방은 날짜·제목·장소만 동기화하고 본문은 절대 덮어쓰지 않는다 */
    if (targetType === 'dept') {
      if (noteChanged || isAutoBody) {
        if (normB(nextAuto) !== curBody) patches[fid + '/body'] = nextAuto;
      } else bodyKept = true;
    } else bodyKept = true;
    /* 1225-94: 심방일정의 체크 부서원 → 연결된 심방교제록 「심방 대상자(people)」 동기화
       · 일정이 최우선: 직전 일정이 넣은 이름은 걷어내고 새 체크 이름을 넣는다(직접 추가한 이름은 보존 · 중복 0) */
    if (targetType === 'visit') {
      var vNewNames = F.visitMemberNamesOf(ev);
      var vPrevNames = prevEv ? F.visitMemberNamesOf(prevEv) : [];
      var vHad = !!ev && (Array.isArray(ev.visitMemberIds) || vNewNames.length || vPrevNames.length);
      if (vHad) {
        var vCur = F.dedupePeople(linked.people || []);
        var vKeep = vCur.filter(function (p) { return vPrevNames.indexOf(F.canonName(p)) < 0; });
        var vMerged = F.dedupePeople(vKeep.concat(vNewNames));
        if (JSON.stringify(vMerged) !== JSON.stringify(vCur)) patches[fid + '/people'] = vMerged;
      }
    }
    await C.db.patch('together_fellowship', patches);
    return { fid: fid, changedTo: changedTo, kept: kept, bodyKept: bodyKept };
  };
  /* 일정 삭제 → 연결만 해제(교제록은 유지). eventId 가 삭제 일정을 가리키는 기록 전부 */
  F.unlinkEventRecords = async function (eid) {
    if (!eid) return 0;
    var list = C.data.together_fellowship || {}, patches = {}, n = 0;
    for (var k in list) {
      if (!Object.prototype.hasOwnProperty.call(list, k)) continue;
      var f = list[k];
      if (!f || typeof f !== 'object' || Array.isArray(f) || ['dept', 'officer', 'visit'].indexOf(f.type) < 0) continue;
      if (f.eventId !== eid) continue;
      patches[k + '/eventId'] = null;
      n++;
    }
    if (n) await C.db.patch('together_fellowship', patches);
    return n;
  };
  /* 1225-74: 교제록 삭제 → 이 교제록을 가리키는 일정의 fellowshipId 만 평탄 PATCH 로 null (일정 본문·제목 등은 유지).
     일정 삭제 쪽 F.unlinkEventRecords 의 반대 방향 대칭 정리. */
  F.unlinkFellowshipEvents = async function (fid) {
    if (!fid) return 0;
    var events = C.data.together_events || {}, patches = {}, n = 0;
    for (var k in events) {
      if (!Object.prototype.hasOwnProperty.call(events, k) || k.charAt(0) === '_') continue;
      var ev = events[k];
      if (!ev || typeof ev !== 'object' || Array.isArray(ev)) continue;
      if (ev.fellowshipId !== fid) continue;
      patches[k + '/fellowshipId'] = null;
      n++;
    }
    if (n) await C.db.patch('together_events', patches);
    return n;
  };
  /* 같은 date+title(또는 일반 이름)로 이미 있는 미연결 교제록 — 달력 일정 불러오기에서 중복 생성 방지 */
  F._sameEventRecord = function (ev, cls, f) {
    if (!f || ['dept', 'officer', 'visit'].indexOf(f.type) < 0) return false;
    if (f.date !== ev.start) return false;
    var ne = F._fmNormTitle(ev.title), nf = F._fmNormTitle(f.title || f.org || '');
    if (!ne || !nf) return false;
    if (ne === nf) return true;
    if (f.type !== cls.type) return false;
    if (f.type === 'dept' && (/^(부서|부서별|전체)?교제$/.test(nf) || /^(부서|부서별|전체)?교제$/.test(ne))) return true;
    if (f.type === 'visit' && (/^(부서)?심방$/.test(nf) || /^(부서)?심방$/.test(ne))) return true;
    if (f.type === 'officer' && (/^임원교제$/.test(nf) || /^임원교제$/.test(ne))) return true;
    return nf.indexOf(ne) >= 0 || ne.indexOf(nf) >= 0;
  };
  F.findUnlinkedRecordForEvent = function (ev, cls, claimed) {
    var list = C.data.together_fellowship || {}, events = C.data.together_events || {}, hits = [];
    for (var k in list) {
      if (!Object.prototype.hasOwnProperty.call(list, k)) continue;
      if (claimed && claimed[k]) continue;
      var f = list[k];
      if (!f || typeof f !== 'object' || Array.isArray(f) || ['dept', 'officer', 'visit'].indexOf(f.type) < 0) continue;
      if (f.eventId === ev.id) continue;
      if (f.eventId && events[f.eventId]) continue;
      if (F.linkedEvent(Object.assign({ id: k }, f))) continue;
      if (!F._sameEventRecord(ev, cls, f)) continue;
      hits.push(Object.assign({ id: k }, f));
    }
    if (!hits.length) return null;
    hits.sort(function (a, b) { return (a.type === cls.type ? 0 : 1) - (b.type === cls.type ? 0 : 1) || (a.createdAt || 0) - (b.createdAt || 0); });
    return hits[0];
  };
  /* 1225-59: 「📅 달력 일정 불러오기」 후보 — 현재 탭 분류(F.classifyEvent(ev).type === type)이면서
     아직 교제록과 연결되지(eventId) 않은 일정을 날짜순으로 모은다.
     같은 date+title 의 미연결 교제록이 있으면 match 로 표시 → 새로 만들지 않고 eventId 만 연결(기존 글 연결). */
  F.syncCandidates = function (type) {
    var evs = (C.events && C.events.all) ? C.events.all() : [];
    evs = evs.slice().sort(function (a, b) { return String(a.start || '').localeCompare(String(b.start || '')) || (a.createdAt || 0) - (b.createdAt || 0); });
    var out = [], claimed = {};
    for (var i = 0; i < evs.length; i++) {
      var ev = evs[i];
      var cls = F.classifyEvent(ev);
      if (!cls) continue;
      if (type && cls.type !== type) continue;
      var already = (C.events && C.events.linkedFellowship) ? C.events.linkedFellowship(ev) : null;
      if (already) continue;
      var match = F.findUnlinkedRecordForEvent(ev, cls, claimed);
      if (match) claimed[match.id] = 1;
      out.push({ ev: ev, cls: cls, type: cls.type, match: match || null });
    }
    return out;
  };
  /* 1225-59: 공용 불러오기 로직 — selectedIds(일정 id 배열)가 주어지면 그 일정만 등록/연결하고
     선택하지 않은 일정은 전혀 건드리지 않는다. selectedIds 없이 호출하면(type 있으면 그 분류만) 예전처럼 전체 미연결 일정을 동기화.
     · 새 일정 → F.autoRecordForEvent (F.autoBodyForEvent 자동 본문 · people/photos 빈 기본값 · eventId)
     · 같은 date+title 미연결 교제록이 있으면 → 새로 만들지 않고 eventId 만 평탄 multi-path PATCH 로 연결(기존 내용 100% 보존) */
  F.syncEventsToFellowship = async function (selectedIds, type) {
    if (!C.auth.isOfficer()) { C.toast('달력 일정 불러오기는 임원 이상만 할 수 있습니다.', 'info'); return { created: 0, linked: 0, skipped: 0, failed: 0 }; }
    var me = C.auth.me() || {};
    var only = null;
    if (Array.isArray(selectedIds)) {
      only = {};
      selectedIds.forEach(function (id) { if (id) only[id] = 1; });
    }
    var evs = (C.events && C.events.all) ? C.events.all() : [];
    evs = evs.slice().sort(function (a, b) { return String(a.start || '').localeCompare(String(b.start || '')) || (a.createdAt || 0) - (b.createdAt || 0); });
    var created = 0, linked = 0, skipped = 0, failed = 0;
    var patches = {}, claimed = {}, evPatches = {};   /* 1225-74: 일정.fellowshipId 도 함께 맞춰 양방향 연결 일관 */
    for (var i = 0; i < evs.length; i++) {
      var ev = evs[i];
      if (only && !only[ev.id]) continue;   /* 1225-59: 선택하지 않은 일정은 전혀 건드리지 않는다 */
      var cls = F.classifyEvent(ev);
      if (!cls) continue;
      if (type && cls.type !== type) continue;   /* 선택 모달을 연 탭 분류와 다른 일정은 제외 */
      var already = (C.events && C.events.linkedFellowship) ? C.events.linkedFellowship(ev) : null;
      if (already) {
        skipped++;
        if (!already.eventId) patches[already.id + '/eventId'] = ev.id;
        if (ev.fellowshipId !== already.id) evPatches[ev.id + '/fellowshipId'] = already.id;
        continue;
      }
      var match = F.findUnlinkedRecordForEvent(ev, cls, claimed);
      if (match) { patches[match.id + '/eventId'] = ev.id; evPatches[ev.id + '/fellowshipId'] = match.id; claimed[match.id] = 1; linked++; continue; }
      try {
        var fid = await C.db.post('together_fellowship', F.autoRecordForEvent(ev, cls, me));
        if (fid) { created++; evPatches[ev.id + '/fellowshipId'] = fid; } else failed++;
      } catch (err) { failed++; }
    }
    if (Object.keys(patches).length) {
      try { await C.db.patch('together_fellowship', patches); } catch (err) { failed++; }
    }
    if (Object.keys(evPatches).length) {
      try { await C.db.patch('together_events', evPatches); } catch (err) { failed++; }
    }
    var parts = [];
    if (created) parts.push('새로 등록 ' + created + '건');
    if (linked) parts.push('기존 기록 연결 ' + linked + '건');
    if (skipped) parts.push('이미 연결 ' + skipped + '건');
    if (failed) parts.push('실패 ' + failed + '건');
    C.toast(parts.length ? ('📅 달력 일정에서 교제록 ' + parts.join(' · ')) : '불러올 새 일정이 없어요.', failed ? 'error' : 'success');
    if (created || linked || failed) F.renderCurrent();
    return { created: created, linked: linked, skipped: skipped, failed: failed };
  };
  /* 예전 시그니처(인자 없음) 호환 — 전체(또는 type 분류만) 미연결 일정 동기화 */
  F.syncFromEvents = async function (type) {
    return F.syncEventsToFellowship(null, type || null);
  };
  /* ---------------- 1225-59 → 1225-60: 「📅 달력 일정 불러오기」 선택 모달 (심플·직관) ----------------
     버튼을 누르면 현재 탭 분류의 미연결 일정 목록을 체크박스로 보여주고, 체크한 일정만 불러온다.
     · 상단: 「전체 · 해제」 텍스트 버튼만 (긴 설명문·배지 제거)
     · 각 행: [체크박스] M/D (요일) 제목 한 줄 — 기존 글 연결인 경우에만 작은 「연결」 표시
     · 하단: 「취소」 / 「불러오기 (N)」(0건이면 비활성) */
  F._syncPick = null;
  F.syncPickRowHtml = function (it, checked) {
    var ev = it.ev;
    var eid = String(ev.id || '');
    return '<label class="f-sync-row' + (checked ? ' on' : '') + '" for="fSyncChk_' + C.esc(eid) + '" data-sync-eid="' + C.esc(eid) + '">' +
      '<input type="checkbox" class="f-sync-chk" id="fSyncChk_' + C.esc(eid) + '" data-eid="' + C.esc(eid) + '"' + (checked ? ' checked' : '') + ' onchange="TG.fellowship.toggleSyncPick(this.getAttribute(\'data-eid\'),this.checked)">' +
      '<span class="f-sync-date">' + C.esc(F._fmMd(ev.start)) + '</span>' +
      '<span class="f-sync-title">' + C.esc(F.eventDisplayTitle(ev)) + '</span>' +
      (it.match ? '<span class="f-sync-link">연결</span>' : '') +
    '</label>';
  };
  F.syncPickerHtml = function () {
    var st = F._syncPick;
    if (!st) return '';
    var n = 0;
    var rows = st.items.map(function (it) {
      var on = !!st.sel[it.ev.id]; if (on) n++;
      return F.syncPickRowHtml(it, on);
    }).join('');
    return '<div class="f-sync-bar">' +
      /* 1225-63: 불러올 일정이 있어도 새 일정을 바로 등록하러 갈 수 있는 작은 링크 */
      '<button type="button" class="f-sync-newlink" id="fSyncNewEv" onclick="TG.fellowship.goRegisterEventFromSync(\'' + F.jsq(st.type) + '\')">＋ 새 일정 등록</button>' +
      '<span class="f-sync-spacer"></span>' +
      '<button type="button" class="f-sync-txt" id="fSyncPickAll" onclick="TG.fellowship.setAllSyncPick(true)">전체</button>' +
      '<span class="f-sync-sep" aria-hidden="true">·</span>' +
      '<button type="button" class="f-sync-txt" id="fSyncPickNone" onclick="TG.fellowship.setAllSyncPick(false)">해제</button>' +
    '</div>' +
    '<div class="f-sync-list" id="fSyncPickList">' + rows + '</div>' +
    '<div class="f-sync-foot">' +
      '<button type="button" class="btn ghost" onclick="TG.closeModal()">취소</button>' +
      '<button type="button" class="btn primary" id="fSyncPickGo" onclick="TG.fellowship.runSyncPick()"' + (n ? '' : ' disabled') + '>불러오기 (' + n + ')</button>' +
    '</div>';
  };
  /* 1225-63: 불러올 새 일정이 0건일 때 안내 모달 — 「📅 일정 등록하러 가기」로 교제록 › 일정 탭 + 해당 분류 머리말 칩이 선택된 일정 추가 폼을 연다 */
  F.SYNC_EMPTY_MSG = '불러올 새 일정이 없어요. 달력에서 먼저 일정을 등록해 주세요.';
  F.SYNC_PREFIX_KIND = { dept: 'dept', officer: 'officer', visit: 'visit' };
  F.syncEmptyHtml = function (type) {
    return '<div class="f-sync-empty" id="fSyncEmptyBox">' +
      '<div class="f-sync-empty-msg" id="fSyncEmptyMsg">' + C.esc(F.SYNC_EMPTY_MSG) + '</div>' +
      '<div class="modal-actions">' +
      '<button type="button" class="btn ghost" id="fSyncEmptyClose" onclick="TG.closeModal()">닫기</button>' +
      '<button type="button" class="btn primary" id="fSyncEmptyGo" onclick="TG.fellowship.goRegisterEventFromSync(\'' + F.jsq(type) + '\')">📅 일정 등록하러 가기</button>' +
      '</div></div>';
  };
  F.goRegisterEventFromSync = function (type) {
    if (C.closeModal) C.closeModal();
    F._syncPick = null;
    if (!C.auth.isOfficer()) { C.toast('일정 추가·수정은 임원 이상만 할 수 있습니다.', 'info'); return false; }
    var kind = F.SYNC_PREFIX_KIND[type] || '';
    /* 교제록 › 일정 탭으로 이동 */
    C.ui.fellowshipType = 'events';
    if (C.saveRoute) C.saveRoute();
    if (C.ui.tab === 'fellowship') { if (C.app && C.app.render) C.app.render(); else F.render(C.$('app')); }
    else if (C.app && C.app.go) C.app.go('fellowship');
    else { C.ui.tab = 'fellowship'; F.render(C.$('app')); }
    if (!C.events || !C.events.openForm) { C.toast('일정 모듈을 불러오지 못했습니다.', 'error'); return false; }
    C.events.openForm(null, kind ? { fellowshipKind: kind } : null);
    return true;
  };
  F.openSyncPicker = function (type) {
    if (!C.auth.isOfficer()) { C.toast('달력 일정 불러오기는 임원 이상만 할 수 있습니다.', 'info'); return; }
    if (['dept', 'officer', 'visit'].indexOf(type) < 0) return;
    var items = F.syncCandidates(type);
    if (!items.length) {
      /* 1225-63: 0건이면 토스트로 끝내지 않고 안내 모달(닫기 / 📅 일정 등록하러 가기) */
      F._syncPick = null;
      C.modal('달력 일정 불러오기', F.syncEmptyHtml(type), { id: 'fSyncEmptyModal' });
      return;
    }
    F._syncPick = { type: type, items: items, sel: {} };
    C.modal('달력 일정 불러오기', F.syncPickerHtml(), { wide: true, id: 'fSyncPickModal' });
  };
  F.toggleSyncPick = function (eid, on) {
    var st = F._syncPick; if (!st || !eid) return;
    if (on) st.sel[eid] = 1; else delete st.sel[eid];
    var row = null;
    try { row = document.querySelector('.f-sync-row[data-sync-eid="' + String(eid).replace(/"/g, '\\"') + '"]'); } catch (e) {}
    if (row && row.classList) row.classList.toggle('on', !!on);
    F.refreshSyncPickState();
  };
  F.setAllSyncPick = function (on) {
    var st = F._syncPick; if (!st) return;
    st.sel = {};
    if (on) st.items.forEach(function (it) { st.sel[it.ev.id] = 1; });
    var box = C.$('fSyncPickList');
    if (box) Array.prototype.forEach.call(box.querySelectorAll('.f-sync-chk'), function (ch) {
      var id = ch.getAttribute('data-eid'), row = ch.closest ? ch.closest('.f-sync-row') : null;
      ch.checked = !!st.sel[id];
      if (row) row.classList.toggle('on', !!st.sel[id]);
    });
    F.refreshSyncPickState();
  };
  F.refreshSyncPickState = function () {
    var st = F._syncPick; if (!st) return;
    var n = 0;
    for (var k in st.sel) if (Object.prototype.hasOwnProperty.call(st.sel, k) && st.sel[k]) n++;
    var go = C.$('fSyncPickGo');
    if (go) { go.disabled = n === 0; go.textContent = '불러오기 (' + n + ')'; }
  };
  F.runSyncPick = async function () {
    var st = F._syncPick; if (!st) return { created: 0, linked: 0, skipped: 0, failed: 0 };
    var ids = st.items.map(function (it) { return it.ev.id; }).filter(function (id) { return !!st.sel[id]; });
    if (!ids.length) { C.toast('불러올 일정을 하나 이상 선택하세요.', 'info'); return { created: 0, linked: 0, skipped: 0, failed: 0 }; }
    var go = C.$('fSyncPickGo'); if (go) go.disabled = true;
    var type = st.type;
    var res = await F.syncEventsToFellowship(ids, type);
    F._syncPick = null;
    if (C.closeModal) C.closeModal();
    return res;
  };
  /* 1225-58(추가): 월간교제록 — 일정에 등록한 제목+교제내용(fellowshipNote)이 최우선.
     일정 교제내용이 있으면 교제록 본문보다 우선하고, 교제록에만 있는 추가 내용은 중복 없이 자연스럽게 합친다. */
  F._fmNormText = function (s) { return String(s == null ? '' : s).replace(/\s+/g, ' ').trim().toLowerCase(); };
  F._fmCombineContent = function (evC, recC) {
    evC = String(evC == null ? '' : evC).replace(/\s+/g, ' ').trim();
    recC = String(recC == null ? '' : recC).replace(/\s+/g, ' ').trim();
    if (!evC) return recC;
    if (!recC) return evC;
    var ne = F._fmNormText(evC), nr = F._fmNormText(recC);
    if (nr === ne) return evC;
    if (nr.indexOf(ne) >= 0) return recC;   /* 교제록이 일정 내용을 포함(+추가 내용) → 중복 없이 교제록 전체 */
    if (ne.indexOf(nr) >= 0) return evC;    /* 일정 교제내용이 더 구체적 → 일정 최우선 */
    return evC + ' / ' + recC;              /* 서로 다른 내용 → 일정 내용 먼저 + 교제록 추가 내용 */
  };
  /* 연결된 교제록 본문에서 자동 첫 줄(날짜·제목 또는 제목)을 떼고 사람이 적은 내용만 — 심방·임원 월간 표시용 */
  F.recNoteText = function (e) {
    if (!e) return '';
    var body = C.rich.toText(String(e.body || '')).replace(/\r\n?/g, '\n').trim();
    if (!body) return '';
    var lines = body.split('\n').map(function (s) { return s.trim(); });
    while (lines.length && !lines[0]) lines.shift();
    if (lines.length && F.deptAutoHeaderRe.test(lines[0])) { lines.shift(); while (lines.length && !lines[0]) lines.shift(); }
    var tt = String(e.title || '').trim();
    if (tt && lines.length && lines[0] === tt) { lines.shift(); while (lines.length && !lines[0]) lines.shift(); }
    return lines.join(' ').replace(/\s+/g, ' ').trim();
  };
  F._fmVisitText = function (it) { return (it.names && it.names.length) ? it.names.join(', ') : (it.title || '심방'); };
  /* 1225-61 → 1225-62: 월간교제록 부서심방 줄 — 달력 일정(동행부 심방)만! 교제록(together_fellowship)은 읽지 않는다.
     「그냥 일정의 제목만」 — 제목만 출력(content ''). eventId 연결과 무관하다. */
  F.fmVisitItems = function (ym, evs) {
    var raw = [];
    var evList = evs || F.monthEvents(ym);
    evList.forEach(function (ev) {
      /* 1225-63: 월간교제 부서심방은 「동행부」 태그 일정만 — 다른 태그(청년회·교회·전국)는 fellowshipKind 가 있어도 제외 */
      if (!F.isTogetherEvent(ev)) return;
      if (!F.isVisitEvent(ev)) return;
      var title = F.eventPrefixTitle(ev);
      var s = ev.start, e = (C.isYmd(ev.end) && ev.end >= s) ? ev.end : s, cur = s, guard = 0;
      while (cur <= e && guard < 40) {
        if (cur.slice(0, 7) === ym) raw.push({ date: cur, kind: 'event', title: title, names: [], content: '', eventId: ev.id || null, recId: null, createdAt: ev.createdAt || 0 });
        if (cur.slice(0, 7) > ym) break;
        cur = fmNextDay(cur); guard++;
      }
    });
    raw.sort(function (a, b) { return String(a.date).localeCompare(String(b.date)) || (a.createdAt || 0) - (b.createdAt || 0); });
    function same(a, b) {
      if (a.date !== b.date) return false;
      if (a.eventId && b.eventId && a.eventId === b.eventId) return true;
      var na = F._fmNormTitle(a.title), nb = F._fmNormTitle(b.title);
      if (!na || !nb) return false;
      if (na === nb) return true;
      var gen = /^(부서)?심방$/;
      if (gen.test(na) || gen.test(nb)) return true;
      return na.indexOf(nb) >= 0 || nb.indexOf(na) >= 0;
    }
    var out = [];
    raw.forEach(function (it) {
      var hit = null;
      for (var i = 0; i < out.length; i++) { if (same(out[i], it)) { hit = out[i]; break; } }
      if (!hit) { out.push({ date: it.date, title: it.title, names: it.names.slice(), content: it.content || '', eventId: it.eventId, recId: it.recId, createdAt: it.createdAt }); return; }
      it.names.forEach(function (n) { if (hit.names.indexOf(n) < 0) hit.names.push(n); });
      if (it.content && !hit.content) hit.content = it.content;
      var ht = F._fmNormTitle(hit.title), itN = F._fmNormTitle(it.title);
      if (/^(부서)?심방$/.test(ht) && itN && !/^(부서)?심방$/.test(itN)) hit.title = it.title;
      if (!hit.eventId && it.eventId) hit.eventId = it.eventId;
      if (!hit.recId && it.recId) hit.recId = it.recId;
      if (it.createdAt && (!hit.createdAt || it.createdAt < hit.createdAt)) hit.createdAt = it.createdAt;
    });
    out.forEach(function (it) {
      /* 1225-62: 「그냥 일정의 제목만」 — 교제록 본문·일정 교제내용을 붙이지 않는다 */
      it.content = '';
      it.text = String(it.title || '').trim() || '심방';
    });
    return out;
  };
  /* 1225-51: 부서교제·임원교제 항목 합치기 — 같은 날짜·같은 내용(제목 정규화·포함관계·대표 낱말)은 하나로 합침 */
  F._fmMergeItems = function (raw, genericRe) {
    raw.sort(function (a, b) { return String(a.date).localeCompare(String(b.date)) || (a.createdAt || 0) - (b.createdAt || 0); });
    function same(a, b) {
      if (a.date !== b.date) return false;
      if (a.eventId && b.eventId && a.eventId === b.eventId) return true;
      var na = F._fmNormTitle(a.title), nb = F._fmNormTitle(b.title);
      if (!na || !nb) return false;
      if (na === nb) return true;
      if (genericRe && (genericRe.test(na) || genericRe.test(nb))) return true;
      return na.indexOf(nb) >= 0 || nb.indexOf(na) >= 0;
    }
    var out = [];
    raw.forEach(function (it) {
      var hit = null;
      for (var i = 0; i < out.length; i++) { if (same(out[i], it)) { hit = out[i]; break; } }
      if (!hit) { out.push({ date: it.date, title: it.title, text: it.text, eventId: it.eventId || null, recId: it.recId || null, createdAt: it.createdAt || 0, evContent: it.kind === 'event' ? (it.content || '') : '', recContent: it.kind === 'rec' ? (it.content || '') : '' }); return; }
      var ht = F._fmNormTitle(hit.title), itN = F._fmNormTitle(it.title);
      /* 제목은 구체적인 쪽을 남긴다(예: '부서교제' 기록 + '12월 부서교제' 일정 → '12월 부서교제') */
      if (genericRe && genericRe.test(ht) && itN && !genericRe.test(itN)) { hit.title = it.title; hit.text = it.text; }
      if (it.kind === 'event' && it.content) hit.evContent = it.content;
      if (it.kind === 'rec' && it.content && !hit.recContent) hit.recContent = it.content;
      if (!hit.eventId && it.eventId) hit.eventId = it.eventId;
      if (!hit.recId && it.recId) hit.recId = it.recId;
      if (it.createdAt && (!hit.createdAt || it.createdAt < hit.createdAt)) hit.createdAt = it.createdAt;
    });
    out.forEach(function (it) {
      var c = F._fmCombineContent(it.evContent, it.recContent);
      it.content = c;
      var t = String(it.title || '').trim();
      it.text = (c && F._fmNormText(t).indexOf(F._fmNormText(c)) < 0) ? (t + ' — ' + c) : t;
    });
    return out;
  };
  /* 1225-61 → 1225-62 → 1225-67: 그 달의 부서교제 목록 — 달력 일정(부서교제)만! 교제록(together_fellowship)은 직접 읽지 않는다.
     표시: title = 달력 일정 제목(머리말 추가글 괄호 정규화) · content = 일정 교제 내용(ev.fellowshipNote) 전문(여러 줄 유지).
     월간 줄은 제목 한 줄 + 내용이 있으면 아랫줄마다 2칸 들여쓰기(F.fmDeptLine) — 제목 줄에는 괄호로 붙이지 않는다. */
  F.fmDeptItems = function (ym, evs) {
    var raw = [];
    var evList = evs || F.monthEvents(ym);
    evList.forEach(function (ev) {
      /* 1225-63: 월간교제록은 전부 「동행부」 태그 일정만 — 다른 태그는 fellowshipKind 가 있어도 제외 */
      if (!F.isTogetherEvent(ev)) return;
      if (!F.isDeptEvent(ev)) return;
      var t = F.eventPrefixTitle(ev);
      var content = String(ev.fellowshipNote == null ? '' : ev.fellowshipNote).replace(/\r\n?/g, '\n').trim();
      /* 1225-68 → 1225-74: 일정 교제 내용(fellowshipNote)이 비어 있으면 eventId 로 연결된 dept 타입 부서교제록의 body 를 폴백으로 쓰되,
         자동 첫 줄(날짜·요일·제목)은 F.pureRecordContent 로 떼어 내 머리줄이 두 줄로 중복되지 않게 한다 */
      if (!content && ev.id) {
        var felList = (C.data && C.data.together_fellowship) || {};
        for (var fk in felList) {
          var fr = felList[fk];
          if (!fr || typeof fr !== 'object' || fr.type !== 'dept' || fr.eventId !== ev.id) continue;
          var fbody = F.pureRecordText(fr, ev);
          if (fbody) { content = fbody; break; }
        }
      }
      var s = ev.start, e = (C.isYmd(ev.end) && ev.end >= s) ? ev.end : s, cur = s, guard = 0;
      while (cur <= e && guard < 40) {
        if (cur.slice(0, 7) === ym) raw.push({ date: cur, kind: 'event', title: t, text: t, content: content, eventId: ev.id || null, recId: null, createdAt: ev.createdAt || 0 });
        if (cur.slice(0, 7) > ym) break;
        cur = fmNextDay(cur); guard++;
      }
    });
    return F._fmMergeDeptItems(raw);
  };
  /* 1225-67: 월간교제록 부서교제 줄 — 「M/D (요일) 제목」 기본 줄, 교제 내용(ev.fellowshipNote)이 있으면
     아랫줄에 앞칸 2칸('  ') 들여쓰기로 넣는다(여러 줄이면 모든 줄마다). 내용이 비면 제목 한 줄만. */
  F.fmDeptLine = function (it) {
    var head = F._fmMd(it && it.date) + ' ' + String((it && it.text) || '').trim();
    var note = String((it && it.content) == null ? '' : it.content).replace(/\r\n?/g, '\n').trim();
    if (!note) return head;
    var body = note.split('\n').map(function (s) { return s.trim(); }).filter(Boolean).map(function (s) { return '  ' + s; }).join('\n');
    return body ? (head + '\n' + body) : head;
  };
  F._fmMergeDeptItems = function (raw) {
    var genericRe = /^(부서|부서별|전체)?교제$/;
    raw.sort(function (a, b) { return String(a.date).localeCompare(String(b.date)) || (a.createdAt || 0) - (b.createdAt || 0); });
    function same(a, b) {
      if (a.date !== b.date) return false;
      if (a.eventId && b.eventId && a.eventId === b.eventId) return true;
      var na = F._fmNormTitle(a.title), nb = F._fmNormTitle(b.title);
      if (!na || !nb) return false;
      if (na === nb) return true;
      if (genericRe.test(na) || genericRe.test(nb)) return true;
      return na.indexOf(nb) >= 0 || nb.indexOf(na) >= 0;
    }
    var out = [];
    raw.forEach(function (it) {
      var hit = null;
      for (var i = 0; i < out.length; i++) if (same(out[i], it)) { hit = out[i]; break; }
      if (!hit) {
        out.push({
          date: it.date, title: it.title,
          eventTitle: it.kind === 'event' ? it.title : '',
          recTitle: it.kind === 'rec' ? it.title : '',
          recText: it.kind === 'rec' ? it.text : '',
          evContent: it.kind === 'event' ? (it.content || '') : '',
          recContent: it.kind === 'rec' ? (it.content || '') : '',
          eventId: it.eventId || null, recId: it.recId || null, createdAt: it.createdAt || 0
        });
        return;
      }
      if (it.kind === 'event') {
        if (!hit.eventTitle || (genericRe.test(F._fmNormTitle(hit.eventTitle)) && !genericRe.test(F._fmNormTitle(it.title)))) hit.eventTitle = it.title;
        if (it.content) hit.evContent = it.content;
      } else {
        if (!hit.recTitle) hit.recTitle = it.title;
        if (!hit.recText) hit.recText = it.text;
        if (!hit.recContent && it.content) hit.recContent = it.content;
      }
      if (!hit.eventId && it.eventId) hit.eventId = it.eventId;
      if (!hit.recId && it.recId) hit.recId = it.recId;
      if (it.createdAt && (!hit.createdAt || it.createdAt < hit.createdAt)) hit.createdAt = it.createdAt;
    });
    return out.map(function (h) {
      var title, text, content;
      if (h.eventTitle) {
        /* 달력 일정 제목이 최우선 — 교제록 제목은 덮어쓰지 않는다 */
        title = h.eventTitle;
        /* 1225-67: 월간 부서교제 줄은 제목만 — 교제 내용(일정 fellowshipNote)은 괄호로 붙이지 않고
           F.fmDeptLine 이 아랫줄 2칸 들여쓰기로 붙인다(여러 줄 그대로 유지 — _fmCombineContent 의 공백 합침을 타지 않는다) */
        text = h.eventTitle;
        content = h.recContent ? F._fmCombineContent(h.evContent, h.recContent) : String(h.evContent == null ? '' : h.evContent).replace(/\r\n?/g, '\n').trim();
      } else {
        title = h.recTitle;
        text = h.recText || h.recTitle;
        content = h.recContent || '';
      }
      return { date: h.date, title: title, text: text, content: content, eventId: h.eventId, recId: h.recId, createdAt: h.createdAt };
    });
  };
  /* 1225-59(사용자 정정) → 1225-61 → 1225-62: 그 달의 임원교제 목록 — 달력 일정(동행부 분류 + 임원 단어 = F.isOfficerEvent)만.
     임원교제록(officer)은 읽지 않는다. 1225-62: 제목만 출력(content '' · fellowshipNote·교제록 본문 붙이지 않음).
     같은 날짜·같은 모임 일정은 F._fmMergeItems 로 합침 */
  F.fmOfficerItems = function (ym, evs) {
    var raw = [];
    var evList = evs || F.monthEvents(ym);
    evList.forEach(function (ev) {
      /* 1225-63: 월간교제 부서임원교제는 「동행부」 태그 일정만 — 다른 태그(청년회·교회·전국)는 fellowshipKind 가 있어도 제외 */
      if (!F.isTogetherEvent(ev)) return;
      if (!F.isOfficerEvent(ev)) return;
      var t = F.eventPrefixTitle(ev) || '임원교제';
      var s = ev.start, e = (C.isYmd(ev.end) && ev.end >= s) ? ev.end : s, cur = s, guard = 0;
      while (cur <= e && guard < 40) {
        if (cur.slice(0, 7) === ym) raw.push({ date: cur, kind: 'event', title: t, text: t, content: '', eventId: ev.id || null, recId: null, createdAt: ev.createdAt || 0 });
        if (cur.slice(0, 7) > ym) break;
        cur = fmNextDay(cur); guard++;
      }
    });
    return F._fmMergeItems(raw, /^임원\s*교제$/);
  };
  F.monthEvents = function (ym) {
    var out = [], evs = (C.data && C.data.together_events) || {};
    for (var k in evs) {
      if (!Object.prototype.hasOwnProperty.call(evs, k) || k.charAt(0) === '_') continue;
      var ev = evs[k];
      if (!ev || typeof ev !== 'object' || Array.isArray(ev) || typeof ev.title !== 'string' || !C.isYmd(ev.start)) continue;
      var e = (C.isYmd(ev.end) && ev.end >= ev.start) ? ev.end : ev.start;
      if (ev.start.slice(0, 7) > ym || e.slice(0, 7) < ym) continue;
      out.push(Object.assign({ id: k }, ev));
    }
    out.sort(function (a, b) { return String(a.start).localeCompare(String(b.start)) || String(a.title).localeCompare(String(b.title), 'ko'); });
    return out;
  };
  /* 달력 주차 표: 일요일 시작 · 주차 | 일 월 화 수 목 금 토 (그 달 밖의 칸은 빈칸) */
  F.monthWeeks = function (ym, days) {
    var y = +ym.slice(0, 4), m = +ym.slice(5, 7), lastDay = new Date(y, m, 0).getDate();
    var first = new Date(y, m - 1, 1);
    var d = new Date(y, m - 1, 1 - first.getDay());
    var end = new Date(y, m - 1, lastDay);
    var weeks = []; days = days || {};
    while (d <= end) {
      var cells = [];
      for (var i = 0; i < 7; i++) {
        var inM = d.getFullYear() === y && d.getMonth() === m - 1;
        var ds = fmYmd(d);
        cells.push({ date: inM ? ds : '', day: inM ? d.getDate() : '', inMonth: inM, items: inM ? (days[ds] || []) : [] });
        d.setDate(d.getDate() + 1);
      }
      weeks.push({ label: (weeks.length + 1) + '주차', cells: cells });
    }
    return weeks;
  };
  /* 1225-51 → 1225-59: 월간 자동 집계 — 지난 달/이번 달 부서교제(동행부 교제 일정 + 부서 교제록) · 부서심방(동행부 심방 일정 + 심방 교제록) · 임원교제(달력의 동행부 임원 일정만, 임원교제록 제외) + 동행부 일정 달력 */
  F.monthlyData = function (ym) {
    ym = fmValidYm(ym) ? ym : F.monthlyYmGet();
    var prevYm = F.monthShift(ym, -1);
    var evs = F.monthEvents(ym);
    var evsPrev = F.monthEvents(prevYm);

    /* 부서교제·부서심방은 동행부 일정 + 교제록을 날짜순 「M/D (요일) 제목/이름」으로 끌어와 같은 날짜·같은 내용은 하나로 합침.
       1225-59: 임원교제는 달력 일정에서만(fmOfficerItems) — 임원교제록 기록은 끌어오지 않는다 */
    var prevDepts = F.fmDeptItems(prevYm, evsPrev);
    var curDepts = F.fmDeptItems(ym, evs);
    var prevVisits = F.fmVisitItems(prevYm, evsPrev);
    var curVisits = F.fmVisitItems(ym, evs);
    var prevOfficers = F.fmOfficerItems(prevYm, evsPrev);
    var curOfficers = F.fmOfficerItems(ym, evs);

    function toLines(list) { return list.map(function (it) { return F._fmMd(it.date) + ' ' + it.text; }); }
    /* 1225-67: 부서교제 줄은 제목 + 교제 내용 아랫줄 2칸 들여쓰기(F.fmDeptLine) */
    function deptToLines(list) { return (list || []).map(function (it) { return F.fmDeptLine(it); }); }
    var prevDeptLines = deptToLines(prevDepts), curDeptLines = deptToLines(curDepts);
    var prevVisitLines = toLines(prevVisits), curVisitLines = toLines(curVisits);
    var prevOfficerLines = toLines(prevOfficers), curOfficerLines = toLines(curOfficers);
    var curVisitNames = [];
    curVisits.forEach(function (it) { it.names.forEach(function (n) { if (curVisitNames.indexOf(n) < 0) curVisitNames.push(n); }); });

    var days = {};
    function add(date, item) { if (!days[date]) days[date] = []; days[date].push(item); }
    /* 1) 동행부 분류 일정 — 심방·임원교제·부서교제는 아래 합친 목록에서 한 번만 표시하고, 나머지 일정만 여기서 표시 */
    evs.forEach(function (ev) {
      if (!F.isTogetherEvent(ev)) return;
      if (F.isVisitEvent(ev) || F.isOfficerEvent(ev) || F.isDeptEvent(ev)) return;
      var s = ev.start, e = (C.isYmd(ev.end) && ev.end >= s) ? ev.end : s, cur = s, guard = 0;
      var dtEv = (C.events && C.events.displayTitle) ? C.events.displayTitle(ev) : (ev.title || '(제목 없음)');
      while (cur <= e && guard < 40) {
        if (cur.slice(0, 7) === ym) add(cur, { kind: 'event', text: dtEv, title: dtEv });
        if (cur.slice(0, 7) > ym) break;
        cur = fmNextDay(cur); guard++;
      }
    });
    /* 2) 합친 목록 — 부서교제(기존 색 #9a3412) · 임원교제(파랑 #1d4ed8) · 부서심방(빨강 #dc2626) */
    curDepts.forEach(function (it) { add(it.date, { kind: 'dept', text: '부서교제', title: it.title }); });
    curOfficers.forEach(function (it) { add(it.date, { kind: 'officer', text: '임원교제', title: it.title }); });
    curVisits.forEach(function (it) { add(it.date, { kind: 'visit', text: it.text, title: it.title }); });

    var weeks = F.monthWeeks(ym, days);
    return {
      ym: ym, prevYm: prevYm,
      prevDeptCount: prevDepts.length, prevDeptLines: prevDeptLines, prevDeptItems: prevDepts,
      curDeptCount: curDepts.length, curDeptLines: curDeptLines, curDeptItems: curDepts,
      prevVisitCount: prevVisits.length, prevVisitLines: prevVisitLines, prevVisits: prevVisits,
      curVisitCount: curVisits.length, curVisitNames: curVisitNames, curVisitLines: curVisitLines, curVisits: curVisits,
      prevOfficerCount: prevOfficers.length, prevOfficerLines: prevOfficerLines, prevOfficerItems: prevOfficers,
      curOfficerCount: curOfficers.length, curOfficerLines: curOfficerLines, curOfficerItems: curOfficers,
      days: days, weeks: weeks
    };
  };
  F.isMonthlyEditing = function (ym) {
    return !!(F.monthlyEdit && F.monthlyEdit.ym === (ym || F.monthlyYmGet()));
  };
  F._fmSnapshot = function () {
    var vals = {};
    F.FM_FIELDS.forEach(function (f) { var el = C.$(f.id); vals[f.id] = el ? String(el.value || '') : ''; });
    var notes = [];
    if (typeof document !== 'undefined' && document.querySelectorAll) {
      Array.prototype.forEach.call(document.querySelectorAll('.fm-note-in'), function (el) { notes.push(String(el.value || '')); });
    }
    return { vals: vals, notes: notes };
  };
  F._fmRestoreSnapshot = function (snap) {
    if (!snap) return;
    F.FM_FIELDS.forEach(function (f) {
      var el = C.$(f.id); if (!el) return;
      el.value = (snap.vals && snap.vals[f.id] != null) ? snap.vals[f.id] : '';
      try { el.rows = Math.max(1, String(el.value).split('\n').length); } catch (e) {}
      F.fmGrow(el);
    });
    if (Array.isArray(snap.notes)) F._fmRenderNotes(snap.notes);
    F.fmUpdateCounts();
  };
  /* 1225-82: 편집 중 입력값을 monthlyEdit.live 에 기록 — 탭을 잠깐 옮겨도·데이터가 바뀌어도 날아가지 않게 */
  F._fmLive = function () {
    if (!F.monthlyEdit) return;
    try { F.monthlyEdit.live = F._fmSnapshot(); } catch (e) {}
  };
  F.fmCanEdit = function () {
    return !!(C.auth.isOfficer() && F.isMonthlyEditing(F.monthlyYmGet()));
  };
  F.startMonthlyEdit = async function () {
    if (!C.auth.isOfficer()) { C.toast('월간교제록 수정은 임원 이상만 할 수 있습니다.', 'info'); return false; }
    var ym = F.monthlyYmGet();
    if (F.isMonthlyEditing(ym)) return true;
    var ref = 'monthly:' + ym;
    var meta = F.monthlyMeta(ym);
    var base = Number(meta.updatedAt || 0);
    var snap = F._fmSnapshot();
    var res = C.editGuard.isHeld(ref) ? { ok: true } : await C.editGuard.acquire(ref, { baseUpdatedAt: base });
    if (!res || !res.ok) {
      if (res && res.lock) { C.editGuard.markLocked(ref, res.lock); C.toast(C.editGuard.lockLabel(res.lock), 'info'); }
      else C.toast('수정 잠금을 얻지 못했습니다. 잠시 후 다시 시도해 주세요.', 'error');
      return false;
    }
    F.monthlyEdit = { ym: ym, ref: ref, baseUpdatedAt: base, snapshot: snap, prevRecord: C.clone(meta), autoSnap: F.fmAutoSnapMap(ym), live: snap };
    F.render(C.$('app'));
    F._fmRestoreSnapshot(snap);
    return true;
  };
  F.cancelMonthlyEdit = async function () {
    var st = F.monthlyEdit; if (!st) return false;
    var ref = st.ref;
    F.monthlyEdit = null;
    if (C.editGuard) { try { await C.editGuard.release(ref); } catch (e) {} }
    /* 1225-82: 취소 후에는 저장된 글에 그 달의 최신 연동 줄을 합친 화면으로 돌아간다(편집 전 스냅샷을 되돌리지 않음 — 그 사이 바뀐 일정도 반영) */
    F.render(C.$('app'));
    return true;
  };
  F._fmNoteRowHtml = function (i, val, editable) {
    return '<div class="fm-note-row"><span class="fm-note-no">' + (i + 1) + ')</span>' +
      '<input class="fm-note-in" id="fmNote' + i + '" type="text" value="' + C.esc(val || '') + '"' + (editable ? ' oninput="TG.fellowship._fmLive()"' : ' disabled') + '>' +
      (editable ? '<button type="button" class="fm-noprint fm-note-del" title="줄 삭제" aria-label="줄 삭제" onclick="TG.fellowship.fmDelNote(' + i + ')">×</button>' : '') + '</div>';
  };
  F.fmNotesValues = function () {
    return Array.prototype.map.call(document.querySelectorAll('.fm-note-in'), function (el) { return String(el.value || '').trim(); });
  };
  F._fmRenderNotes = function (vals) {
    var box = C.$('fmNotes'); if (!box) return;
    var editable = F.fmCanEdit();
    box.innerHTML = vals.map(function (v, i) { return F._fmNoteRowHtml(i, v, editable); }).join('');
  };
  F.fmAddNote = function () { if (!F.fmCanEdit()) return; var v = F.fmNotesValues(); v.push(''); F._fmRenderNotes(v); F._fmLive(); };
  F.fmDelNote = function (i) {
    if (!F.fmCanEdit()) return;
    var v = F.fmNotesValues();
    if (v.length <= 1) v = ['']; else v.splice(i, 1);
    F._fmRenderNotes(v); F._fmLive();
  };
  /* 1225-51: 월간교제 5개 칸 — 저장값이 비어 있으면 달력·교제록에서 끌어온 줄("- M/D (요일) …")로 기본값을 채우고,
     저장된 글이 있으면 그대로 유지한다. 모든 칸은 수정 가능한 textarea 하나로 통일. */
  F.FM_FIELDS = [
    { id: 'fmPrevDept', key: 'prevDept', lines: 'prevDeptLines' },
    { id: 'fmPrevVisit', key: 'prevVisit', lines: 'prevVisitLines' },
    { id: 'fmCurDept', key: 'curDept', lines: 'curDeptLines' },
    { id: 'fmCurVisit', key: 'curVisit', lines: 'curVisitLines' },
    { id: 'fmCurOfficer', key: 'curOfficer', lines: 'curOfficerLines' }
  ];
  F.fmAutoText = function (lines) {
    return (lines || []).filter(function (l) { return String(l).trim(); }).map(function (l) { return '- ' + l; }).join('\n');
  };
  /* ---------- 1225-82: 연동된 일정·교제록 자동 반영 (수기 글 보호 병합) ----------
     · 월간교제 5개 칸의 저장 글은 「연동 블록」(달력·교제록에서 자동으로 만든 '- M/D (요일) …' 줄 + 그 아랫줄 들여쓰기)과
       「수기 글」(사용자가 직접 쓴 줄·고친 줄)이 섞여 있다.
     · 화면을 열 때·일정/교제록 데이터가 바뀔 때마다 그 달의 최신 자동 줄(F.monthlyData)로 연동 블록만 제자리에 바꿔 끼우고
       수기 글은 그대로 둔다 — ↻ 다시 불러오기를 누르지 않아도 반영된다(이 자동 반영은 DB에 쓰지 않는다).
     · 저장할 때 그 시점의 자동 줄 목록을 meta.autoSnap 에 함께 저장해 두고, 다음 반영 때 「직전 자동 줄과 똑같은 블록」만
       연동 블록으로 인식한다 → 사용자가 고친 줄은 연동 블록으로 오인되지 않아 절대 덮어쓰지 않는다.
     · 예전 문서(autoSnap 없음)는 '- M/D (요일)' 형식의 블록을 연동 블록으로 보고 최신 자동 줄로 바꾼다(수기 줄은 보존).
     · 저장된 글에 연동 블록이 하나도 없으면(사용자가 전부 수기로 고친 칸) 그 칸은 손대지 않는다.
     · 편집 중에는 F.render 가 입력 중인 값을 스냅샷으로 지켜 타이핑을 날리지 않는다. */
  F.FM_AUTO_HEAD_RE = /^- \d{1,2}\/\d{1,2} \([일월화수목금토]\)/;
  function fmNormBlock(s) {
    return String(s == null ? '' : s).replace(/\r\n?/g, '\n').split('\n').map(function (l) { return l.replace(/[ \t]+$/, ''); }).join('\n').trim();
  }
  F.fmNormBlock = fmNormBlock;
  F.fmAutoBlocks = function (lines) {
    return (lines || []).filter(function (l) { return String(l).trim(); }).map(function (l) { return '- ' + String(l).replace(/\r\n?/g, '\n'); });
  };
  /* 저장 글을 블록으로 나눈다 — item: '- M/D (요일) …' 줄(+ 아랫줄 들여쓰기) / text·gap: 그 밖의 줄 */
  F._fmParseBlocks = function (text) {
    var lines = String(text == null ? '' : text).replace(/\r\n?/g, '\n').split('\n');
    var out = [], cur = null;
    for (var i = 0; i < lines.length; i++) {
      var ln = lines[i];
      if (F.FM_AUTO_HEAD_RE.test(ln)) { cur = { kind: 'item', lines: [ln] }; out.push(cur); continue; }
      if (cur && /^[ \t]+\S/.test(ln)) { cur.lines.push(ln); continue; }
      cur = null;
      out.push(ln.trim() ? { kind: 'text', lines: [ln] } : { kind: 'gap', lines: [''] });
    }
    return out;
  };
  F._fmHeadParts = function (blockText) {
    var first = String(blockText || '').split('\n')[0];
    var m = /^- (\d{1,2}\/\d{1,2} \([일월화수목금토]\))\s*(.*)$/.exec(first);
    if (!m) return null;
    return { date: m[1], rest: m[2].replace(/\s+/g, ' ').trim() };
  };
  /* 수기로 고친 항목 블록이 직전 자동 블록에서 파생된 것인지(같은 날짜·제목 앞부분) — 같은 일정이 두 줄로 겹치지 않게 */
  F._fmEditedFrom = function (oldBlock, manualBlock) {
    var ha = F._fmHeadParts(oldBlock), hb = F._fmHeadParts(manualBlock);
    if (!ha || !hb || ha.date !== hb.date) return false;
    var a = ha.rest, b = hb.rest;
    if (!a || !b) return a === b;
    if (a === b || b.indexOf(a) === 0 || a.indexOf(b) === 0) return true;
    var aCore = a.split(/\s+[—–-]\s+|:\s*/)[0].trim(), bCore = b.split(/\s+[—–-]\s+|:\s*/)[0].trim();
    return !!aCore && !!bCore && (aCore === bCore || b.indexOf(aCore) === 0 || a.indexOf(bCore) === 0);
  };
  /* 저장 글 + 직전 자동 줄 목록(oldAutoBlocks: 없으면 옛 문서 → null) + 최신 자동 줄(newBlocks) → 화면에 보일 글 */
  F.fmMergeMonthly = function (savedText, oldAutoBlocks, newBlocks) {
    var saved = String(savedText == null ? '' : savedText).replace(/\r\n?/g, '\n');
    var newB = (newBlocks || []).slice();
    if (!saved.trim()) return newB.join('\n');
    var blocks = F._fmParseBlocks(saved);
    var legacy = !Array.isArray(oldAutoBlocks);
    var oldPool = legacy ? [] : oldAutoBlocks.map(fmNormBlock);
    var used = {};
    var info = blocks.map(function (b) {
      if (b.kind !== 'item') return { linked: false };
      if (legacy) return { linked: true };
      var nb = fmNormBlock(b.lines.join('\n'));
      for (var j = 0; j < oldPool.length; j++) { if (!used[j] && oldPool[j] === nb) { used[j] = 1; return { linked: true }; } }
      return { linked: false };
    });
    var linkedCount = 0;
    info.forEach(function (x) { if (x.linked) linkedCount++; });
    if (!linkedCount) return saved;   /* 연동 줄이 하나도 없으면 전부 수기로 쓴 칸 → 그대로 보존 */
    var manualItems = [];
    blocks.forEach(function (b, i) { if (b.kind === 'item' && !info[i].linked) manualItems.push(fmNormBlock(b.lines.join('\n'))); });
    var claimedOld = {};
    if (!legacy) oldPool.forEach(function (ob, j) {
      if (used[j]) return;
      for (var k = 0; k < manualItems.length; k++) { if (F._fmEditedFrom(ob, manualItems[k])) { claimedOld[j] = 1; break; } }
    });
    var emitNew = newB.filter(function (s) {
      var n = fmNormBlock(s);
      for (var k = 0; k < manualItems.length; k++) if (manualItems[k] === n) return false;
      if (!legacy) for (var j = 0; j < oldPool.length; j++) if (claimedOld[j] && oldPool[j] === n) return false;
      return true;
    });
    var out = [], inserted = false;
    blocks.forEach(function (b, i) {
      if (info[i].linked) {
        if (!inserted) { emitNew.forEach(function (s) { out.push(s); }); inserted = true; }
        return;
      }
      out.push(b.lines.join('\n'));
    });
    return out.join('\n').replace(/^\n+|\n+$/g, '');
  };
  F.fmLineCount = function (text) {
    return String(text == null ? '' : text).split(/\r?\n/).filter(function (s) { return String(s).trim().length > 0; }).length;
  };
  F.fmFieldText = function (meta, md, f) {
    var saved = (meta && meta[f.key] != null) ? String(meta[f.key]) : '';
    var newB = F.fmAutoBlocks(md[f.lines]);
    if (!saved.trim().length) return newB.join('\n');
    var oldB = (meta && meta.autoSnap && Array.isArray(meta.autoSnap[f.key])) ? meta.autoSnap[f.key] : null;
    return F.fmMergeMonthly(saved, oldB, newB);
  };
  F.fmGrow = function (el) {
    if (!el || !el.style) return;
    try { el.style.height = 'auto'; if (el.scrollHeight) el.style.height = (el.scrollHeight + 2) + 'px'; } catch (e) {}
  };
  F.fmInput = function (el) { F.fmGrow(el); F.fmUpdateCounts(); F._fmLive(); };
  /* 회수 표기(2) 부서심방 N회 진행 / N회 계획)를 textarea의 비어 있지 않은 실제 줄 수와 실시간 연동 */
  F.fmUpdateCounts = function () {
    var p = C.$('fmPrevVisit'), c = C.$('fmCurVisit');
    var pn = C.$('fmPrevVisitN'), cn = C.$('fmCurVisitN');
    if (p && pn) pn.textContent = String(F.fmLineCount(p.value));
    if (c && cn) cn.textContent = String(F.fmLineCount(c.value));
  };
  F.fmInitSheet = function () {
    if (typeof document === 'undefined' || !document.querySelectorAll) return;
    Array.prototype.forEach.call(document.querySelectorAll('.fm-ta'), F.fmGrow);
    F.fmUpdateCounts();
  };
  /* ↻ 달력에서 다시 불러오기 — 5개 칸을 최신 달력·교제록 기준으로 다시 채움(적어 둔 글이 있으면 덮어쓰기 확인) */
  F.fmAutoValues = function (ym) {
    var md = F.monthlyData(fmValidYm(ym) ? ym : F.monthlyYmGet());
    var out = {};
    F.FM_FIELDS.forEach(function (f) { out[f.id] = F.fmAutoText(md[f.lines]); });
    return out;
  };
  /* 1225-82: 그 달의 자동 줄 목록 — 저장할 때 meta.autoSnap 에 함께 남겨 다음 자동 반영의 기준이 된다 */
  F.fmAutoSnapMap = function (ym) {
    var md = F.monthlyData(fmValidYm(ym) ? ym : F.monthlyYmGet());
    var out = {};
    F.FM_FIELDS.forEach(function (f) { out[f.key] = F.fmAutoBlocks(md[f.lines]); });
    return out;
  };
  /* ↻ 다시 불러오기 직후: 지금 칸에 들어간 글은 최신 자동 줄 그대로 → autoSnap·live 도 최신으로 */
  F._fmAfterReload = function () {
    if (!F.monthlyEdit) return;
    F.monthlyEdit.autoSnap = F.fmAutoSnapMap(F.monthlyYmGet());
    try { F.monthlyEdit.live = F._fmSnapshot(); } catch (e) {}
  };
  F._fmApplyAuto = function (vals) {
    var n = 0;
    F.FM_FIELDS.forEach(function (f) {
      var el = C.$(f.id); if (!el) return;
      el.value = (vals && vals[f.id]) || '';
      try { el.rows = Math.max(1, String(el.value).split('\n').length); } catch (e) {}
      F.fmGrow(el); n++;
    });
    F.fmUpdateCounts();
    return n;
  };
  F.reloadMonthly = function () {
    if (!C.auth.isOfficer()) { C.toast('달력에서 다시 불러오기는 임원 이상만 할 수 있습니다.', 'info'); return false; }
    if (!F.isMonthlyEditing(F.monthlyYmGet())) { C.toast('먼저 수정하기를 눌러 주세요.', 'info'); return false; }
    var vals = F.fmAutoValues(F.monthlyYmGet());
    var hasText = false;
    F.FM_FIELDS.forEach(function (f) { var el = C.$(f.id); if (el && String(el.value || '').trim()) hasText = true; });
    if (hasText) {
      C.confirmBox('달력·교제록에서 5개 칸을 다시 불러옵니다. 지금 적어 둔 글이 덮어써집니다.', function () {
        F._fmApplyAuto(vals);
        F._fmAfterReload();
        C.toast('달력·교제록에서 다시 불러왔습니다.', 'success');
      });
      return 'confirm';
    }
    F._fmApplyAuto(vals);
    F._fmAfterReload();
    C.toast('달력·교제록에서 다시 불러왔습니다.', 'success');
    return true;
  };
  F.monthlyHtml = function () {
    var ym = F.monthlyYmGet();
    var md = F.monthlyData(ym);
    var meta = F.monthlyMeta(ym);
    var can = C.auth.isOfficer();
    var editing = F.isMonthlyEditing(ym);
    var editable = can && editing;
    var dis = editable ? '' : ' disabled';
    var y = +ym.slice(0, 4), mo = +ym.slice(5, 7);
    var texts = {};
    F.FM_FIELDS.forEach(function (f) { texts[f.id] = F.fmFieldText(meta, md, f); });
    function area(id, ph) {
      var val = texts[id] || '';
      var rows = Math.max(1, String(val).split('\n').length);
      return '<textarea class="fm-ta" id="' + id + '" rows="' + rows + '" placeholder="' + C.esc(ph) + '" oninput="TG.fellowship.fmInput(this)"' + dis + '>' + C.esc(val) + '</textarea>';
    }
    var noteLines = String(meta.notes || '').split('\n');
    if (!noteLines.some(function (s) { return String(s).trim(); })) noteLines = ['', ''];
    var notesHtml = noteLines.map(function (s, i) { return F._fmNoteRowHtml(i, s, editable); }).join('');
    var weeksHtml = md.weeks.map(function (w) {
      return '<tr><th class="fm-wk">' + C.esc(w.label) + '</th>' + w.cells.map(function (c) {
        if (!c.inMonth) return '<td class="fm-day fm-out"></td>';
        var items = c.items.map(function (it) {
          return '<div class="fm-it fm-it-' + it.kind + '" title="' + C.esc(it.title || '') + '">' + C.esc(it.text) + '</div>';
        }).join('');
        return '<td class="fm-day' + (c.date === C.today() ? ' fm-today' : '') + '" data-date="' + c.date + '"><span class="fm-dn">' + c.day + '</span>' + items + '</td>';
      }).join('') + '</tr>';
    }).join('');
    return '<div class="fm-card card" id="fmCard">' +
      '<div class="fm-toolbar fm-noprint">' +
        '<div class="fm-nav">' +
          '<button type="button" class="mini-btn fm-navb" id="fmPrev" aria-label="이전 달" onclick="TG.fellowship.shiftMonthly(-1)">◀</button>' +
          '<span class="fm-ym" id="fmYm">' + y + '년 ' + mo + '월</span>' +
          '<button type="button" class="mini-btn fm-navb" id="fmNext" aria-label="다음 달" onclick="TG.fellowship.shiftMonthly(1)">▶</button>' +
        '</div>' +
        /* 1225-82: 일정·교제록 변동이 연동 줄에 자동으로 반영된다는 작은 안내 */
        '<span class="fm-auto-hint" id="fmAutoHint" title="일정·교제록이 바뀌면 이 화면의 연동 줄이 자동으로 최신 내용으로 반영됩니다(직접 쓴 글은 그대로 유지)">일정·교제록 변동 자동 반영</span>' +
        '<div class="fm-tools">' +
          (editable ? '<button type="button" class="btn small ghost" id="fmReload" title="달력·교제록에서 5개 칸을 다시 불러옵니다" onclick="TG.fellowship.reloadMonthly()">↻ 달력에서 다시 불러오기</button>' : '') +
          '<button type="button" class="btn small ghost" id="fmPrint" onclick="TG.fellowship.printMonthly()">🖨 인쇄 / PDF 저장</button>' +
          /* 1225-107: 월간교제록 PNG 이미지 저장 — 열람 전용(일반 회원)·임원·편집 중 모두 사용 가능 */
          '<button type="button" class="btn small ghost" id="fmImgBtn" onclick="TG.fellowship.saveMonthlyImage()">🖼 이미지 저장</button>' +
          (can
            ? (editing
              ? '<span class="fm-edit-acts"><button type="button" class="btn small ghost" id="fmCancel" onclick="TG.fellowship.cancelMonthlyEdit()">취소</button><button type="button" class="btn small primary" id="fmSave" onclick="TG.fellowship.saveMonthly()">수정 완료</button></span>'
              : '<button type="button" class="btn small primary" id="fmEditBtn" data-eg-ref="monthly:' + C.esc(ym) + '" data-eg-label="수정하기" onclick="TG.fellowship.startMonthlyEdit()">수정하기</button>')
            : '<span class="muted small" id="fmRo">🔒 열람 전용</span>') +
        '</div>' +
      '</div>' +
      '<div class="fm-sheet" id="fmSheet">' +
        '<div class="fm-head"><span class="fm-badge" id="fmBadge">동행부</span><span class="fm-titlebar" id="fmTitlebar">' + mo + '월 교제/심방 월간 정리</span></div>' +
        '<section class="fm-sec">' +
          '<div class="fm-h">○ 지난 달 내용(교제 및 심방 내용)</div>' +
          '<div class="fm-sub">1) 부서교제 내용</div>' +
          area('fmPrevDept', '부서교제 내용 (달력 일정에서 자동으로 채워집니다 · 교제 내용은 아랫줄에)') +
          '<div class="fm-sub" id="fmPrevVisitSub">2) 부서심방: <span id="fmPrevVisitN">' + F.fmLineCount(texts.fmPrevVisit) + '</span>회 진행</div>' +
          area('fmPrevVisit', '부서심방 내용 (달력·교제록에서 자동으로 채워집니다)') +
        '</section>' +
        '<section class="fm-sec">' +
          '<div class="fm-h">○ 이번 달 내용 및 계획(교제 내용 및 심방, 임원교제 계획 수립)</div>' +
          '<div class="fm-sub">1) 부서교제 내용</div>' +
          area('fmCurDept', '부서교제 내용 (달력 일정에서 자동으로 채워집니다 · 교제 내용은 아랫줄에)') +
          '<div class="fm-sub" id="fmCurVisitSub">2) 부서심방 계획: <span id="fmCurVisitN">' + F.fmLineCount(texts.fmCurVisit) + '</span>회 계획(심방 일정 표시)</div>' +
          area('fmCurVisit', '부서심방 계획 (달력·교제록에서 자동으로 채워집니다)') +
          '<div class="fm-sub">3) 부서임원교제 계획(임원교제 일정 표시)</div>' +
          area('fmCurOfficer', '부서임원교제 계획 (달력·교제록에서 자동으로 채워집니다)') +
        '</section>' +
        '<section class="fm-sec">' +
          '<div class="fm-h">○ ' + mo + '월 일정</div>' +
          '<table class="fm-cal" id="fmCal"><thead><tr>' +
            ['주차', '일', '월', '화', '수', '목', '금', '토'].map(function (t) { return '<th>' + t + '</th>'; }).join('') +
          '</tr></thead><tbody>' + weeksHtml + '</tbody></table>' +
        '</section>' +
        '<section class="fm-sec">' +
          '<div class="fm-h">○ 특이사항 및 건의사항</div>' +
          '<div class="fm-notes" id="fmNotes">' + notesHtml + '</div>' +
          (editable ? '<button type="button" class="btn small ghost fm-noprint fm-note-add" id="fmNoteAdd" onclick="TG.fellowship.fmAddNote()">+ 줄 추가</button>' : '') +
        '</section>' +
      '</div>' +
    '</div>';
  };
  F.saveMonthly = async function (force) {
    try {
      if (!C.auth.isOfficer()) { C.toast('월간교제록 저장은 임원 이상만 할 수 있습니다.', 'info'); return false; }
      var ym = F.monthlyYmGet();
      var st = F.monthlyEdit;
      if (!st || st.ym !== ym) { C.toast('먼저 수정하기를 눌러 주세요.', 'info'); return false; }
      var me = C.auth.me();
      var ref = st.ref;
      var lr = C.editGuard.isHeld(ref) ? { ok: true } : await C.editGuard.acquire(ref, { baseUpdatedAt: st.baseUpdatedAt });
      if (!lr || !lr.ok) {
        if (lr && lr.lock) { C.editGuard.markLocked(ref, lr.lock); C.toast(C.editGuard.lockLabel(lr.lock), 'info'); }
        else C.toast('수정 잠금을 얻지 못했습니다. 잠시 후 다시 시도해 주세요.', 'error');
        return false;
      }
      var prevRec = st.prevRecord ? C.clone(st.prevRecord) : C.clone(F.monthlyMeta(ym));
      if (!force) {
        var cf = await C.editGuard.checkConflict(ref, st.baseUpdatedAt);
        if (cf.conflict) {
          var choice = await C.editGuard.promptConflict();
          if (choice === 'cancel') return false;
          if (choice === 'reload') {
            F.monthlyEdit = null;
            await C.editGuard.release(ref);
            try { await C.db.load(); } catch (e0) {}
            F.render(C.$('app'));
            C.toast('최신 내용을 불러왔습니다.', 'info');
            return false;
          }
          if (cf.remote) prevRec = C.clone(cf.remote);
        }
      }
      if (prevRec && Object.keys(prevRec).length) await C.editGuard.saveBackup(ref, prevRec, me);
      var notes = F.fmNotesValues().filter(function (s) { return !!s; }).join('\n');
      /* 1225-82: 지금 저장한 글에 들어 있는 연동 줄 목록(autoSnap)을 함께 저장 — 다음 자동 반영에서 수기 글과 연동 글을 구분하는 기준 */
      var autoSnapMap = (st.autoSnap && typeof st.autoSnap === 'object') ? st.autoSnap : F.fmAutoSnapMap(ym);
      var patch = {
        prevDept: C.val('fmPrevDept'), prevVisit: C.val('fmPrevVisit'),
        curDept: C.val('fmCurDept'), curVisit: C.val('fmCurVisit'), curOfficer: C.val('fmCurOfficer'),
        autoSnap: autoSnapMap,
        notes: notes, updatedAt: Date.now(), updatedBy: (me && (me.name || me.id)) || ''
      };
      var flatM = {};
      Object.keys(patch).forEach(function (k) { flatM[ym + '/' + k] = patch[k]; });
      await C.db.patch(F.MONTHLY_PATH, flatM);
      if (C.history) {
        var hadM = !!(prevRec && Object.keys(prevRec).length);
        var mtitle = String(ym).slice(0, 4) + '년 ' + Number(String(ym).slice(5, 7)) + '월 월간교제록';
        await C.history.log('monthly', ym, hadM ? 'update' : 'create', mtitle, hadM ? prevRec : null, Object.assign({}, prevRec || {}, patch));
      }
      F.monthlyEdit = null;
      await C.editGuard.release(ref);
      F.render(C.$('app'));
      C.toast('월간교제록이 저장되었습니다.', 'success');
      return true;
    } catch (e) {
      if (!e.code) C.toast(e.message || '오류', 'error');
      return false;
    }
  };
  F.printMonthly = function () {
    if (typeof document !== 'undefined' && document.querySelectorAll) {
      Array.prototype.forEach.call(document.querySelectorAll('.fm-ta'), F.fmGrow);
      F.fmUpdateCounts();
    }
    try { window.print(); } catch (e) {}
  };
  /* ---------- 1225-107: 월간교제록 PNG 이미지 저장 ----------
     html2canvas 는 textarea/input 의 여러 줄 글을 잘라 먹는다 → #fmSheet 를 그대로 캡처하지 않고
     고정 폭 794px(A4 비율) 오프스크린 복제 컨테이너에 옮겨 담은 뒤 캡처한다.
       · 복제본에서 .fm-noprint(줄 추가·삭제 버튼 등) 제거
       · 모든 textarea · input[type=text] 를 같은 클래스(모양·글자)의 <div class="fm-img-text"> 로 치환하고 실제 입력값을 textContent 로 넣는다
         (여러 줄은 white-space:pre-wrap 으로 그대로, HTML 태그는 텍스트로만 표시, 빈 칸은 nbsp 로 최소 높이 유지)
       · 원래 화면(#fmSheet)은 건드리지 않는다. 캡처가 끝나면 복제 컨테이너는 반드시 DOM 에서 제거한다. */
  F.MONTHLY_IMG_WIDTH = 794;
  F.monthlyImageName = function (ym) {
    return '동행부_월간교제록_' + (fmValidYm(ym) ? ym : F.monthlyYmGet()) + '.png';
  };
  F.buildMonthlyImageNode = function (sheet, ym) {
    var src = sheet || C.$('fmSheet');
    if (!src) return null;
    var stage = document.createElement('div');
    stage.className = 'fm-img-stage';
    stage.setAttribute('data-fm-img-stage', '1');
    stage.setAttribute('aria-hidden', 'true');
    stage.style.width = F.MONTHLY_IMG_WIDTH + 'px';
    var clone = src.cloneNode(true);
    clone.removeAttribute('id');
    clone.className = String(src.className || 'fm-sheet') + ' fm-img-sheet';
    /* 인쇄 전용 버튼·줄 추가/삭제 같은 .fm-noprint 는 이미지에 넣지 않는다 */
    Array.prototype.forEach.call(clone.querySelectorAll('.fm-noprint'), function (n) { if (n.parentNode) n.parentNode.removeChild(n); });
    /* 입력칸 → 글상자 치환: 원본(live)의 실제 값(.value)을 그대로 쓴다 */
    var liveFields = Array.prototype.slice.call(src.querySelectorAll('textarea, input'));
    var cloneFields = Array.prototype.slice.call(clone.querySelectorAll('textarea, input'));
    cloneFields.forEach(function (el, i) {
      var live = liveFields[i] || null;
      var tag = String(el.tagName || '').toLowerCase();
      var type = String(el.getAttribute('type') || 'text').toLowerCase();
      if (tag === 'input' && type !== 'text') return;
      var val = live && live.value != null ? String(live.value) : String(el.value != null ? el.value : (el.getAttribute('value') || ''));
      var d = document.createElement('div');
      var cls = String(el.className || '').trim();
      d.className = (cls ? cls + ' ' : '') + 'fm-img-text' + (cls.indexOf('fm-note-in') >= 0 ? ' fm-img-note' : '');
      if (live && live.disabled) d.classList.add('is-ro');
      if (!val.trim()) d.classList.add('is-empty');
      d.textContent = val;
      if (el.parentNode) el.parentNode.replaceChild(d, el);
    });
    /* 복제본 안의 id 는 모두 제거해 원본(#fmSheet·#fmCal …)과 겹치지 않게 한다 */
    Array.prototype.forEach.call(clone.querySelectorAll('[id]'), function (n) { n.removeAttribute('id'); });
    stage.appendChild(clone);
    return stage;
  };
  F.saveMonthlyImage = function () {
    var btn = C.$('fmImgBtn');
    if (!btn || btn.disabled || F._fmImgBusy) return Promise.resolve(false);
    var ym = F.monthlyYmGet();
    var fname = F.monthlyImageName(ym);
    var orig = btn.getAttribute('data-fm-label');
    if (orig == null) { orig = btn.textContent; btn.setAttribute('data-fm-label', orig); }
    btn.disabled = true;
    btn.textContent = '이미지 만드는 중…';
    F._fmImgBusy = true;
    var stage = null;
    function dropStage() {
      if (stage && stage.parentNode) stage.parentNode.removeChild(stage);
      stage = null;
    }
    function restore() {
      F._fmImgBusy = false;
      var b = C.$('fmImgBtn');
      if (b) { b.disabled = false; b.textContent = orig; }
    }
    function fail() {
      dropStage();
      restore();
      if (C.toast) C.toast('이미지를 만들지 못했어요. 화면을 캡처해 저장해 주세요.', 'error');
      return false;
    }
    try {
      stage = F.buildMonthlyImageNode(C.$('fmSheet'), ym);
      if (!stage) return Promise.resolve(fail());
      document.body.appendChild(stage);
    } catch (e) { return Promise.resolve(fail()); }
    var run;
    if (window.TGPoster && typeof window.TGPoster.saveImage === 'function') {
      var h = 1123;
      try {
        var inner = stage.firstChild;
        h = Math.max(1123, Math.ceil(stage.scrollHeight || (inner && inner.scrollHeight) || 0));
      } catch (e2) {}
      run = window.TGPoster.saveImage(stage, fname, { backgroundColor: '#ffffff', windowWidth: F.MONTHLY_IMG_WIDTH, windowHeight: h });
    } else {
      run = Promise.reject(new Error('no-poster'));
    }
    return Promise.resolve(run).then(function (msg) {
      dropStage();
      restore();
      if (C.toast && msg) C.toast(msg, 'success');
      return true;
    }, function () {
      return fail();
    }).then(function (ok) {
      dropStage();
      return ok;
    });
  };

  F.confirmDelete = function (type, id) {
    C.confirmBox('이 교제록을 삭제할까요? 삭제하면 되돌릴 수 없습니다.', async function () {
      try {
        var delRec = C.clone((C.data.together_fellowship || {})[id] || null);
        await C.db.del('together_fellowship/' + id);
        if (delRec && C.history) await C.history.log('fellowship', id, 'delete', F.recordDisplayTitle(delRec) || delRec.title || '', delRec, null);
        /* 1225-74: 이 교제록을 가리키던 일정의 fellowshipId 연결만 평탄 PATCH 로 해제(일정 본문·제목은 유지) */
        var unlinked = 0;
        try { unlinked = await F.unlinkFellowshipEvents(id); } catch (e1) {}
        if (C.lsDel) C.lsDel(F.draftKeyFor(type, id, null));
        C.toast(unlinked ? '삭제되었습니다. 연결된 일정 ' + unlinked + '건은 연결만 해제했습니다.' : '삭제되었습니다.');
        F.renderCurrent();
      } catch (e) {}
    });
  };
  /* 1225-50: 창 크기가 바뀌면 카드 속 정적 포스터 글자 크기를 다시 맞춘다 */
  if (typeof window !== 'undefined' && window.addEventListener) {
    window.addEventListener('resize', function () { if (window.TGPoster && TGPoster.fitStatic) TGPoster.fitStatic(document); });
    /* 1225-51: 인쇄 직전(Ctrl+P 포함)에도 월간교제 textarea 높이를 내용에 맞춰 펼쳐 잘림 없이 출력 */
    window.addEventListener('beforeprint', function () {
      if (typeof document !== 'undefined' && document.querySelectorAll) Array.prototype.forEach.call(document.querySelectorAll('.fm-ta'), F.fmGrow);
    });
  }
})();
