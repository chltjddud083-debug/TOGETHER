/* 동행부 앱 — missions: 임원 4대 미션(조각말씀·맥체인·감사일기·기도 10분), 벌금 자동 계산 */
(function () {
  'use strict';
  var C = TG;
  var M = {};
  C.missions = M;

  M.DEFS = [
    { k: 'mcheyne', name: '성경읽기', icon: '📚', hint: '맥체인 4본문 + 오늘의 성경을 모두 읽으면 성공' },
    { k: 'prayer', name: '기도 10분', icon: '⏱', hint: '10분 달성 시 자동 기록 · 계속 누적' },
    { k: 'piece', name: '조각말씀 나누기', icon: '📖', hint: '오늘의 조각말씀을 읽고 묵상을 나눠요' },
    { k: 'thanks', name: '감사일기', icon: '🙏', hint: '감사 제목·내용을 남겨요' }
  ];
  M.SHORT = { mcheyne: '성경읽기', prayer: '기도 10분', piece: '조각말씀', thanks: '감사일기' };
  M.TINY = { mcheyne: '성경', prayer: '기도', piece: '말씀', thanks: '감사' };
  M.defOf = function (k) { for (var i = 0; i < M.DEFS.length; i++) if (M.DEFS[i].k === k) return M.DEFS[i]; return null; };
  /* 1225-56: 주 목표 횟수 1~7회 — 7회=매일(기존 daily), 1~6회=주 N회 미션(기존 weekly + weeklyTarget) */
  M.clampTarget = function (v, fallback) {
    var n = Number(v);
    if (!isFinite(n)) n = Number(fallback);
    if (!isFinite(n)) n = 1;
    n = Math.round(n);
    if (n < 1) n = 1;
    if (n > 7) n = 7;
    return n;
  };
  M.freqLabel = function (f, target) {
    if (f !== 'weekly') return '매일';
    return '주 ' + M.clampTarget(target == null ? 1 : target, 1) + '회';
  };

  /* ---------------- 설정 ---------------- */
  M.cfg = function () {
    var raw = C.data.together_mission_config || {};
    var out = { pieceDefaultLink: raw.pieceDefaultLink || '', startDate: C.isYmd(raw.startDate) ? raw.startDate : C.today() };
    M.DEFS.forEach(function (d) {
      var r = raw[d.k] || {};
      var defFreq = d.k === 'thanks' ? 'weekly' : 'daily';
      var freq = (r.freq === 'weekly' || r.freq === 'daily') ? r.freq : defFreq;
      var fine = (r.fine !== undefined && r.fine !== null && r.fine !== '') ? Number(r.fine) : 1000;
      if (isNaN(fine) || fine < 0) fine = 0;
      /* 기존 저장값에 weeklyTarget 이 없으면: 주 1회=1회, 매일=7회(자연스러운 기본값) */
      var wt = (freq === 'weekly')
        ? M.clampTarget((r.weeklyTarget === undefined || r.weeklyTarget === null || r.weeklyTarget === '') ? 1 : r.weeklyTarget, 1)
        : 7;
      out[d.k] = { freq: freq, fine: fine, weeklyTarget: wt };
    });
    return out;
  };
  M.saveConfig = async function () {
    try {
      if (!C.auth.isOwner()) throw new Error('오너가 정한 공통 미션 기준입니다. 변경은 오너만 가능합니다.');
      var raw = C.data.together_mission_config || {};
      var start = C.val('cfgStart');
      if (!C.isYmd(start)) throw new Error('시작 기준일을 올바르게 입력하세요.');
      var out = { startDate: start, pieceDefaultLink: C.val('cfgLink') };
      M.DEFS.forEach(function (d) {
        /* 1225-56: 주 목표 선택값 — 'daily'(=주 7회)·'7' → 매일, '1'~'6' → 주 N회, 구버전 'weekly' → 주 1회 */
        var raw56 = String(C.val('cfgFreq_' + d.k) || '');
        var f, target;
        if (raw56 === 'weekly') { f = 'weekly'; target = 1; }
        else if (raw56 === 'daily' || raw56 === '') { f = 'daily'; target = 7; }
        else {
          target = M.clampTarget(raw56, 1);
          f = target >= 7 ? 'daily' : 'weekly';
        }
        var fine = Number(C.val('cfgFine_' + d.k));
        if (isNaN(fine) || fine < 0) throw new Error(d.name + ' 벌금은 0 이상의 숫자로 입력하세요.');
        out[d.k] = { freq: f, fine: Math.round(fine), weeklyTarget: target };
      });
      /* 참여자 명단·입금 완료 표시·본인 정산 기록은 규칙 저장과 별개 — 기존 지정값을 보존 */
      if (raw.participants && typeof raw.participants === 'object') out.participants = C.clone(raw.participants);
      if (raw.finePaid && typeof raw.finePaid === 'object') out.finePaid = C.clone(raw.finePaid);
      if (raw.fineSettlements && typeof raw.fineSettlements === 'object') out.fineSettlements = C.clone(raw.fineSettlements);
      if (raw.mcheynePeriod && typeof raw.mcheynePeriod === 'object') out.mcheynePeriod = C.clone(raw.mcheynePeriod); /* 1225-101: 화면 설정은 없앴지만 기존 DB 값은 지우지 않고 보존(코드에서는 무시) */
      /* 1225-84: 정산 입금 계좌(settleAccount)는 규칙 저장과 별도 카드에서 관리 — 규칙 저장 시 덮어쓰지 않고 보존 */
      if (raw.settleAccount && typeof raw.settleAccount === 'object') out.settleAccount = C.clone(raw.settleAccount);
      out.savedAt = Date.now(); out.savedBy = (C.auth.me() || {}).name || '';
      await C.db.set('together_mission_config', out);
      C.toast('미션 설정이 저장되었습니다.', 'success');
      M.render(C.$('app'));
    } catch (e) { if (!e.code) C.toast(e.message || '오류', 'error'); }
  };

  /* ---------------- 미션 참여자 (together_mission_config/participants) ---------------- */
  /* 설정 전(undefined)에는 승인된 오너·관리자·임원이 기본 참여자. 저장 뒤에는 true인 계정만. */
  M.hasParticipantsSet = function () {
    var raw = C.data.together_mission_config || {};
    return !!(raw.participants && typeof raw.participants === 'object');
  };
  M.participantMap = function () {
    var raw = C.data.together_mission_config || {};
    var users = C.data.together_users || {}, out = {}, k, u;
    var set = M.hasParticipantsSet();
    for (k in users) {
      u = users[k]; if (!u || u.deletedAt) continue;
      if (u.status === 'pending' || u.status === 'rejected') continue;
      if (set) out[k] = raw.participants[k] === true;
      else out[k] = (u.role === 'owner' || u.role === 'admin' || u.role === 'officer');
    }
    return out;
  };
  M.isParticipant = function (ukey) {
    var u = (C.data.together_users || {})[ukey];
    if (!u || u.deletedAt) return false;
    if (u.status === 'pending' || u.status === 'rejected') return false;
    var raw = C.data.together_mission_config || {};
    if (raw.participants && typeof raw.participants === 'object') return raw.participants[ukey] === true;
    return u.role === 'owner' || u.role === 'admin' || u.role === 'officer';
  };
  M.participants = function () {
    var users = C.data.together_users || {}, list = [];
    for (var k in users) { if (M.isParticipant(k)) list.push(Object.assign({ key: k }, users[k])); }
    var ord = { owner: 0, admin: 1, officer: 2, member: 3 };
    list.sort(function (a, b) { return (ord[a.role] - ord[b.role]) || String(a.name || '').localeCompare(String(b.name || ''), 'ko'); });
    return list;
  };
  M.canEditParticipants = function () { return C.auth.isOwner() || C.auth.isAdmin(); };
  M.setParticipant = async function (key, on) {
    if (!M.canEditParticipants()) { C.toast('미션 참여자 지정은 오너·관리자만 변경할 수 있습니다.', 'error'); return false; }
    var map = M.participantMap();
    map[key] = !!on;
    try {
      await C.db.set('together_mission_config/participants', map);
      C.toast(on ? '미션 참여자로 추가되었습니다.' : '미션 참여에서 제외되었습니다.', 'success');
      return true;
    } catch (e) { if (!e.code) C.toast(e.message || '오류', 'error'); return false; }
  };
  M.saveParticipants = async function () {
    if (!M.canEditParticipants()) { C.toast('미션 참여자 지정은 오너·관리자만 변경할 수 있습니다.', 'error'); return false; }
    var chks = document.querySelectorAll('.part-chk');
    var map = {};
    for (var i = 0; i < chks.length; i++) {
      var key = chks[i].getAttribute('data-user');
      if (key) map[key] = !!chks[i].checked;
    }
    if (!Object.keys(map).length) { C.toast('지정할 계정이 없습니다.', 'info'); return false; }
    try {
      await C.db.set('together_mission_config/participants', map);
      C.toast('미션 참여자가 저장되었습니다.', 'success');
      M.render(C.$('app'));
      return true;
    } catch (e) { if (!e.code) C.toast(e.message || '오류', 'error'); return false; }
  };

  /* ---------------- 맥체인 ---------------- */
  M._map = null;
  M.buildMap = function () {
    if (M._map) return M._map;
    var map = {}, days = (window.MCHEYNE && window.MCHEYNE.days) || [];
    var d = new Date(2023, 0, 1); // 365일 평년 기준 월-일 매핑
    for (var i = 0; i < days.length; i++) {
      map[(d.getMonth() + 1) + '-' + d.getDate()] = i;
      d.setDate(d.getDate() + 1);
    }
    M._map = map; return map;
  };
  function validYmd(s) { return C.isYmd(s) && C.ymd(C.parseYmd(s)) === s; }
  /* 1225-56: 맥체인은 다음 날(미래 날짜)을 미리 체크할 수 없다 — 로컬/KST 오늘(YYYY-MM-DD) 기준 */
  M.MC_FUTURE_MSG = '내일(00:00 이후)부터 체크할 수 있어요';
  M.isMcFuture = function (ymd) {
    if (!C.isYmd(ymd)) return false;
    var t = C.today();
    return C.isYmd(t) && ymd > t;
  };
  /* 1225-96: 지난 날짜 잠금 — 어제 이전 날짜(ymd < 오늘)의 성경읽기·기도는 들어가서 말씀은 읽을 수 있지만
     완료 체크·해제·취소(쓰기)는 잠긴다. 오늘(그날)에만 조작할 수 있고, DB 기존 기록은 건드리지 않는다 */
  M.MC_PAST_MSG = '지난 날짜는 완료 체크할 수 없어요 (그날에만 체크할 수 있어요)';
  M.PR_PAST_MSG = '지난 날짜 기도 기록은 취소할 수 없어요';
  M.WEEK_LOCK_MSG = '지난주에 쓴 글은 수정·삭제할 수 없어요';
  M.isMcPast = function (ymd) {
    if (!C.isYmd(ymd)) return false;
    var t = C.today();
    return C.isYmd(t) && ymd < t;
  };
  /* 1225-96: 지난 주(월~일) 글 — 이번 주 월요일 이전 날짜에 쓴 조각말씀·감사일기는 목록에서는 읽히지만 수정·삭제 잠금 */
  M.isPastWeekDate = function (ymd) {
    if (!C.isYmd(ymd)) return false;
    var t = C.today();
    if (!C.isYmd(t)) return false;
    return ymd < C.weekStart(t);
  };
  M.isEntryLocked = function (e) { return !!(e && M.isPastWeekDate(e.date)); };
  /* 1225-101: 「1독 기간 설정」 기능 제거 — 2027-01-01 사용자 지시 "그냥 1독기간 자체를 없애고 년마다 집계되는거로해 1월1일부터 새로운 1독으로".
     - 맥체인 본문(M.dayIndex·M.refsOf)은 기간과 상관없이 매년 1월 1일이 Day 1로 반복된다(월-일 매핑).
     - 원형 그래프·요약(bibleStats·mcProgress)은 항상 그 해 1월 1일 ~ 12월 31일 기준으로 집계한다(해가 바뀌면 0부터 새 1독).
     - 운영 DB 의 together_mission_config/mcheynePeriod 키는 삭제하지 않고 코드에서 완전히 무시한다(과거 기록도 그대로).
     activeRange 는 그래프/요약(bibleStats·mcProgress)의 표시 집계 범위로만 쓴다.
     DB(together_mission_mcheyne)·일별 미션 완료 판정·벌금 계산에는 아무 영향 없음. */
  /* 1225-105: year 인자(2026 숫자/문자열 또는 'YYYY-MM-DD')를 주면 그 해 1/1~12/31, 생략하면 오늘(C.today())의 연도.
     성경읽기 시트처럼 날짜를 돌려 보는 화면은 선택한 날짜의 연도를 넘겨 그 해 그래프를 본다. */
  M._yearOf = function (year) {
    if (year !== undefined && year !== null && year !== '') {
      var s = String(year).trim();
      if (/^\d{4}$/.test(s)) return s;
      if (validYmd(s.slice(0, 10))) return s.slice(0, 4);
    }
    var t = String(C.today() || '');
    return validYmd(t) ? t.slice(0, 4) : String(new Date().getFullYear());
  };
  M.activeRange = function (ukey, year) {
    var y = M._yearOf(year);
    return { start: y + '-01-01', end: y + '-12-31', custom: false, year: y };
  };
  M.inActiveRange = function (ymd, ukey, year) {
    if (!validYmd(ymd)) return false;
    var r = M.activeRange(ukey, year);
    return ymd >= r.start && ymd <= r.end;
  };
  /* 맥체인 읽기표: 항상 매년 반복(월-일 매핑) — 2026-01-01 · 2027-01-01 · 2028-01-01 모두 Day 1(창세기 1 / 마태복음 1 / 에스라 1 / 사도행전 1),
     12월 31일은 Day 365. 365일 표에 없는 2월 29일만 undefined. mcheynePeriod 는 읽기표에 관여하지 않는다. */
  M.dayIndex = function (ymd, ukey) {
    if (!validYmd(ymd)) return undefined;
    var d = C.parseYmd(ymd);
    return M.buildMap()[(d.getMonth() + 1) + '-' + d.getDate()];
  };
  M.refsOf = function (ymd, ukey) {
    var i = M.dayIndex(ymd, ukey);
    var days = (window.MCHEYNE && window.MCHEYNE.days) || [];
    return (i === undefined || i === null || !days[i]) ? null : days[i];
  };
  M.todayRefs = M.refsOf;
  /* 맥체인 구절 표시용: 숫자 끝에 '장'을 붙인다 ("요한복음 13" → "요한복음 13장", "역대하 27-28" → "역대하 27–28장") · 절 범위 구절은 그대로 절 표기 */
  M.refLabel = function (ref) {
    var s = String(ref == null ? '' : ref);
    if (C.bible && C.bible.parseRef) {
      var p = C.bible.parseRef(s);
      if (p && p.title) return p.title;
    }
    return s;
  };
  /* 슬롯 값은 기존 boolean true(하위 호환) 또는 {done, completedAt, late} 객체. 메타는 <날짜>/_meta/<i>에도 저장 가능 */
  function slotDone(v) {
    if (v && typeof v === 'object') return v.done === undefined ? true : !!v.done;
    return !!v && v !== false;
  }
  M.mcheyneState = function (ukey, ymd) {
    var m = ((C.data.together_mission_mcheyne || {})[ukey] || {})[ymd] || {};
    var out = [false, false, false, false];
    for (var i = 0; i < 4; i++) out[i] = slotDone(m[i]);
    return out;
  };
  /* 완료 시각·지각 메타. 기존 boolean true는 메타 없음 = 정상 완료(소급 피해 없음) */
  M.mcheyneSlotInfo = function (ukey, ymd, i) {
    var day = ((C.data.together_mission_mcheyne || {})[ukey] || {})[ymd] || {};
    var v = day[i];
    var done = slotDone(v);
    var meta = null;
    if (v && typeof v === 'object') meta = v;
    if (!meta && day._meta && typeof day._meta === 'object' && day._meta[i]) meta = day._meta[i];
    var late = false, completedAt = 0;
    if (meta) {
      completedAt = meta.completedAt || 0;
      if (meta.late === true) late = true;
      else if (meta.late === false) late = false;
      else if (completedAt) {
        var ld = M.localYmdOf(completedAt);
        if (ld && C.isYmd(ymd)) {
          var freq = (M.cfg().mcheyne || {}).freq || 'daily';
          late = ld > (freq === 'weekly' ? C.weekEnd(ymd) : ymd);
        }
      }
    }
    return { done: done, late: done && late, completedAt: completedAt };
  };
  /* 1225-69: 그날 필수 본문 수 — 오늘의 성경이 있는 날(2026-12-28~2027-08-02)은 맥체인 4본문 + 오늘의 성경 1본문 = 5본문, 그 밖의 날은 맥체인 4본문 = 4본문 */
  M.mcheyneDayTotal = function (ymd) { return M.todayBibleOf(ymd) ? 5 : 4; };
  /* 1225-69: 그날 완료 = 맥체인 4본문 모두 읽음 AND (오늘의 성경이 있는 날이면 _todayBible[ymd] === true) */
  M.mcheyneDayDone = function (ukey, ymd) {
    var s = M.mcheyneState(ukey, ymd);
    if (!(s[0] && s[1] && s[2] && s[3])) return false;
    return M.todayBibleOf(ymd) ? M.todayBibleState(ukey, ymd) : true;
  };
  /* 그날 필수 본문(4 또는 5) 모두 + 맥체인 4본문·오늘의 성경 모두 제시간(지각 없음) = 벌금 면제 성공 */
  M.mcheyneDayOnTime = function (ukey, ymd) {
    if (!M.mcheyneDayDone(ukey, ymd)) return false;
    for (var i = 0; i < 4; i++) if (M.mcheyneSlotInfo(ukey, ymd, i).late) return false;
    /* 1225-74: 오늘의 성경도 자정 넘겨 체크했으면 지각 — 제시간 성공(벌금 면제)이 아니다 */
    if (M.todayBibleOf(ymd) && M.todayBibleInfo(ukey, ymd).late) return false;
    return true;
  };
  M.toggleMcheyne = async function (ymd, i) {
    var me = C.auth.me(); if (!me) throw new Error('로그인이 필요합니다.');
    if (M.isMcFuture(ymd)) { var fErr = new Error(M.MC_FUTURE_MSG); fErr.future = true; throw fErr; }
    /* 1225-96: 지난 날짜는 완료 체크/해제 불가 (뷰어·카드 어느 경로에서 불러도 쓰기 0건) */
    if (M.isMcPast(ymd)) { var pErr = new Error(M.MC_PAST_MSG); pErr.past = true; throw pErr; }
    if (!M.refsOf(ymd, me.key)) throw new Error('이 날짜는 맥체인 읽기표에 없습니다.');
    var cur = M.mcheyneState(me.key, ymd)[i];
    var base = 'together_mission_mcheyne/' + me.key + '/' + ymd;
    if (cur) {
      var dayNode = ((C.data.together_mission_mcheyne || {})[me.key] || {})[ymd] || {};
      var hasMeta = !!(dayNode._meta && typeof dayNode._meta === 'object' && dayNode._meta[i] !== undefined);
      var delOps = [C.db.del(base + '/' + i)];
      if (hasMeta) delOps.push(C.db.del(base + '/_meta/' + i).catch(function () {}));
      await Promise.all(delOps);
    } else {
      var late = M.isLateFor('mcheyne', ymd);
      var ts = Date.now();
      // 낙관적 로컬 반영이 같은 틱에 끝나도록 두 쓰기를 동시에 시작한다
      var pMeta = C.db.set(base + '/_meta/' + i, { completedAt: ts, late: late });
      var pSlot = C.db.set(base + '/' + i, true);
      try { await Promise.all([pMeta, pSlot]); }
      catch (e) { try { await Promise.all([pMeta.catch(function () {}), pSlot.catch(function () {})]); } catch (e2) {} throw e; }
    }
    return !cur;
  };
  M.mcProgress = function (ukey, year) {
    var m = (C.data.together_mission_mcheyne || {})[ukey] || {};
    var done = 0, read = 0;
    for (var k in m) {
      if (k === '_period') continue;
      /* 1225-85: 그래프·요약 집계는 활성 기간(해당 연도 1/1~12/31, 1225-101부터 항상 연도 기준) 안의 날짜만 합산 — 1225-105: year 를 주면 그 해 기준 */
      if (!M.inActiveRange(k, ukey, year)) continue;
      if (!M.refsOf(k, ukey)) continue;
      var day = m[k] || {}; var c = 0;
      for (var i = 0; i < 4; i++) if (day[i]) c++;
      read += c;
      /* 1225-69: 완료 일수는 맥체인 4본문 + (있는 날) 오늘의 성경 1본문까지 읽어야 1일 */
      if (M.mcheyneDayDone(ukey, k)) done++;
    }
    return { done: done, total: 365, pct: Math.round(done / 365 * 100), readings: read };
  };

  /* ---------------- 1225-68: 광양교회 성경읽기 「오늘의 성경」 (신약 하루 1장씩 · 218일) ---------------- */
  /* 데이터: window.MCHEYNE.todayBible.days (2026-12-28 마가복음 15장 ~ 2027-08-02 요한계시록 22장).
     체크 저장: together_mission_mcheyne/<uid>/_todayBible/<ymd> = { done: true, completedAt: ts, late: bool } (1225-74~) — 맥체인 4본문 슬롯(0~3)·_meta 와 분리 저장되고,
     기존 boolean true 값은 메타 없음(= 정상 완료)으로 호환해 읽는다.
     1225-69부터 그날 완료 판정(맥체인 4본문 + 오늘의 성경 = 5본문)과 완료 일수에 함께 반영된다.
     1225-70부터 읽은 장은 M.bibleStats 의 누적 장수(체크한 본문의 장 수 합계)에 합산되어 1,189장(1독)을 넘어도 계속 증가한다.
     같은 장을 다시 체크해도 초과분으로 누적되고, 1독 완료 판별에는 고유 장 집합(uniqueRead)을 쓴다. */
  M.TODAY_BIBLE_START = '2026-12-28';
  M.TODAY_BIBLE_END = '2027-08-02';
  M._todayBibleMap = null;
  M.todayBibleOf = function (ymd) {
    if (!validYmd(ymd)) return null;
    if (M._todayBibleMap === null) {
      var tb = (window.MCHEYNE && window.MCHEYNE.todayBible) || null;
      var map = {}, days = (tb && tb.days) || [];
      for (var i = 0; i < days.length; i++) { var it = days[i]; if (it && C.isYmd(it.date)) map[it.date] = it; }
      M._todayBibleMap = map;
    }
    return M._todayBibleMap[ymd] || null;
  };
  /* 1225-74: 오늘의 성경 완료 시각·지각 메타 — 맥체인 슬롯(mcheyneSlotInfo)과 같은 규칙.
     기존 boolean true(메타 없음)는 정상 완료로 읽고, 새 기록 { done, completedAt, late } 객체도 읽는다. */
  M.todayBibleInfo = function (ukey, ymd) {
    var tb = ((C.data.together_mission_mcheyne || {})[ukey] || {})._todayBible || {};
    var v = tb[ymd];
    var done = (v && typeof v === 'object') ? (v.done === undefined ? true : !!v.done) : (!!v && v !== false);
    var meta = (v && typeof v === 'object') ? v : null;
    var late = false, completedAt = 0;
    if (meta) {
      completedAt = meta.completedAt || 0;
      if (meta.late === true) late = true;
      else if (meta.late === false) late = false;
      else if (completedAt) {
        var ld = M.localYmdOf(completedAt);
        if (ld && C.isYmd(ymd)) {
          var freq = (M.cfg().mcheyne || {}).freq || 'daily';
          late = ld > (freq === 'weekly' ? C.weekEnd(ymd) : ymd);
        }
      }
    }
    return { done: done, late: done && late, completedAt: completedAt };
  };
  M.todayBibleState = function (ukey, ymd) { return M.todayBibleInfo(ukey, ymd).done; };
  M.toggleTodayBibleAt = async function (ymd) {
    var me = C.auth.me(); if (!me) throw new Error('로그인이 필요합니다.');
    if (!validYmd(ymd)) throw new Error('날짜가 올바르지 않습니다.');
    if (M.isMcFuture(ymd)) { var fErr = new Error(M.MC_FUTURE_MSG); fErr.future = true; throw fErr; }
    /* 1225-96: 지난 날짜는 완료 체크/해제 불가 */
    if (M.isMcPast(ymd)) { var pErr = new Error(M.MC_PAST_MSG); pErr.past = true; throw pErr; }
    if (!M.todayBibleOf(ymd)) throw new Error('이 날짜는 오늘의 성경 읽기표에 없습니다.');
    var cur = M.todayBibleState(me.key, ymd);
    var path = 'together_mission_mcheyne/' + me.key + '/_todayBible/' + ymd;
    if (cur) await C.db.del(path);
    else {
      /* 1225-74: 새 체크는 완료 시각·지각 메타를 함께 저장 — 지난 날짜의 뒤늦은 체크는 진도엔 남고 지각·벌금 판정이 붙는다 */
      var late = M.isLateFor('mcheyne', ymd);
      await C.db.set(path, { done: true, completedAt: Date.now(), late: late });
    }
    return !cur;
  };

  /* ---------------- 자정(23:59) 마감 · 지각 판정 ---------------- */
  /* 로컬 날짜 기준: 완료 시각(ms/ISO/문자열) → YYYY-MM-DD */
  M.localYmdOf = function (ts) {
    if (ts == null || ts === '') return '';
    try {
      var d = new Date(ts);
      if (isNaN(d.getTime())) return '';
      return C.ymd(d);
    } catch (e) { return ''; }
  };
  /* 지금(오늘) 이 미션 날짜를 체크/완료하면 지각인가?
     매일 미션 = 그날 밤 12시(23:59:59) 마감 · 주 1회 미션 = 그 주 일요일 밤 12시 마감 */
  M.isLateFor = function (kind, ymd) {
    if (!C.isYmd(ymd)) return false;
    var cfg = M.cfg();
    var freq = (cfg[kind] && cfg[kind].freq) || 'daily';
    var t = C.today();
    if (freq === 'weekly') return t > C.weekEnd(ymd);
    return t > ymd;
  };
  /* 조각말씀·감사일기 글: date보다 createdAt(현지 날짜)이 늦으면 지각 (late 필드가 있으면 우선) */
  M.entryLate = function (kind, e) {
    if (!e) return false;
    if (e.late === true) return true;
    if (e.late === false) return false;
    if (e.createdAt) {
      var ld = M.localYmdOf(e.createdAt);
      if (ld && C.isYmd(e.date)) {
        var cfg = M.cfg();
        var freq = (cfg[kind] && cfg[kind].freq) || 'daily';
        return ld > (freq === 'weekly' ? C.weekEnd(e.date) : e.date);
      }
    }
    return false;
  };
  /* 기도 완료 기록 1건의 지각 여부 */
  M.prayerRecLate = function (date, rec) {
    if (!rec) return false;
    if (rec.late === true) return true;
    if (rec.late === false) return false;
    if (rec.completedAt) {
      var ld = M.localYmdOf(rec.completedAt);
      if (ld && C.isYmd(date)) {
        var cfg = M.cfg();
        var freq = (cfg.prayer && cfg.prayer.freq) || 'daily';
        return ld > (freq === 'weekly' ? C.weekEnd(date) : date);
      }
    }
    return false;
  };

  /* 1225-102: 기도 기록 완료 판정 — done === false 이거나 max(sec, elapsedSec) < 600 이면 미완료(진행 중·10분 미만).
     레거시 호환: done 필드가 없는 옛 기록은 sec/elapsedSec 이 600 이상이면 완료로 인정한다. */
  M.prayerRecDone = function (rec) {
    if (!rec || typeof rec !== 'object') return false;
    if (rec.done === false) return false;
    var hasSec = (rec.sec !== undefined && rec.sec !== null) || (rec.elapsedSec !== undefined && rec.elapsedSec !== null);
    /* 아주 옛 기록(sec·elapsedSec 필드 자체가 없고 completedAt 만 있음)은 600초로 간주(1225-87 prayerRecSec 폴백과 동일) */
    if (!hasSec) return !!(rec.completedAt || rec.done === true);
    var mx = Math.max(Number(rec.sec) || 0, Number(rec.elapsedSec) || 0);
    return mx >= 600;
  };

  /* ---------------- 성공 날짜 집합 ---------------- */
  /* 진도·기록 표시용 (지각 기록도 포함) */
  M.datesWith = function (kind, ukey) {
    var set = {};
    if (kind === 'piece' || kind === 'thanks') {
      var col = kind === 'piece' ? C.data.together_mission_piece : C.data.together_mission_thanks;
      for (var id in col) { var e = col[id]; if (e && e.userKey === ukey && e.date) set[e.date] = true; }
    } else if (kind === 'mcheyne') {
      var m = (C.data.together_mission_mcheyne || {})[ukey] || {};
      for (var d in m) { if (M.mcheyneDayDone(ukey, d)) set[d] = true; }
    } else if (kind === 'prayer') {
      var p = (C.data.together_mission_prayer || {})[ukey] || {};
      for (var d2 in p) { var day = p[d2] || {}; for (var k in day) { if (day[k] && M.prayerRecDone(day[k])) { set[d2] = true; break; } } }
    }
    return set;
  };
  /* 벌금 계산용: 제시간(자정 마감 전)에 완료되어 벌금 면제되는 날짜만 */
  M.onTimeDatesWith = function (kind, ukey) {
    var set = {};
    if (kind === 'piece' || kind === 'thanks') {
      var col = kind === 'piece' ? C.data.together_mission_piece : C.data.together_mission_thanks;
      for (var id in col) {
        var e = col[id];
        if (e && e.userKey === ukey && e.date && !M.entryLate(kind, e)) set[e.date] = true;
      }
    } else if (kind === 'mcheyne') {
      var m = (C.data.together_mission_mcheyne || {})[ukey] || {};
      for (var d in m) { if (M.mcheyneDayOnTime(ukey, d)) set[d] = true; }
    } else if (kind === 'prayer') {
      var p = (C.data.together_mission_prayer || {})[ukey] || {};
      for (var d2 in p) {
        var day = p[d2] || {};
        for (var k in day) {
          var rec = day[k];
          if (rec && M.prayerRecDone(rec) && !M.prayerRecLate(d2, rec)) { set[d2] = true; break; }
        }
      }
    }
    return set;
  };
  M.isDone = function (ukey, ymd) {
    var out = {};
    M.DEFS.forEach(function (d) { out[d.k] = !!M.datesWith(d.k, ukey)[ymd]; });
    return out;
  };
  /* 1225-56: 하루 여러 번 기록해도 미션 인정은 1일 1회 — [from, to] 사이 서로 다른 인정 날짜 수 */
  M.acceptedDays = function (kind, ukey, from, to) {
    var set = M.datesWith(kind, ukey), n = 0;
    for (var d in set) {
      if (!set[d]) continue;
      if (from && d < from) continue;
      if (to && d > to) continue;
      n++;
    }
    return n;
  };
  /* 그 사람이 그 날 이미 기록(인정)했는지 — 조각말씀·감사일기·기도 */
  M.hasRecordOn = function (kind, ukey, ymd) {
    if (!C.isYmd(ymd)) return false;
    return !!M.datesWith(kind, ukey)[ymd];
  };
  M.officers = function () {
    var users = C.data.together_users || {}, list = [];
    for (var k in users) {
      var u = users[k]; if (!u || u.deletedAt) continue;
      if (u.status === 'pending' || u.status === 'rejected') continue;
      if (u.role === 'member') continue;
      list.push(Object.assign({ key: k }, u));
    }
    var ord = { owner: 0, admin: 1, officer: 2, member: 3 };
    list.sort(function (a, b) { return (ord[a.role] - ord[b.role]) || String(a.name || '').localeCompare(String(b.name || ''), 'ko'); });
    return list;
  };
  /* 현재 주기(매일=오늘, 주 N회=이번 주 월~일 목표 횟수) 기준 4대 미션 상태: done / doing(주간 미완료) / todo(오늘 미완료) */
  M.cycleStatus = function (ukey) {
    var cfg = M.cfg(), today = C.today(), wkS = C.weekStart(today), wkE = C.weekEnd(today);
    var out = {}, done = 0, dailyDone = 0, dailyTotal = 0, weeklyDone = 0, weeklyTotal = 0;
    var weeklyCount = 0, weeklyGoal = 0, weeklyInfo = {};
    M.DEFS.forEach(function (d) {
      var c = cfg[d.k], freq = c.freq, target = c.weeklyTarget, set = M.datesWith(d.k, ukey), ok = false, dt, cnt = 0;
      if (freq === 'weekly') {
        weeklyTotal++; weeklyGoal += target;
        for (dt = wkS; dt <= wkE && dt <= today; dt = C.addDays(dt, 1)) { if (set[dt]) cnt++; }
        ok = cnt >= target;
        if (ok) weeklyDone++;
        weeklyCount += Math.min(cnt, target);
        weeklyInfo[d.k] = { count: cnt, target: target, done: ok };
      } else {
        dailyTotal++;
        ok = !!set[today];
        if (ok) dailyDone++;
      }
      out[d.k] = ok ? 'done' : (freq === 'weekly' ? 'doing' : 'todo');
      if (ok) done++;
    });
    return { status: out, done: done, total: M.DEFS.length, dailyDone: dailyDone, dailyTotal: dailyTotal, weeklyDone: weeklyDone, weeklyTotal: weeklyTotal, weeklyCount: weeklyCount, weeklyGoal: weeklyGoal, weeklyInfo: weeklyInfo };
  };
  M.userName = function (key) { var u = (C.data.together_users || {})[key]; return u ? (u.name || u.id || '(이름 없음)') : '(알 수 없음)'; };

  /* ---------------- 기간 & 벌금 계산 ---------------- */
  /* 정산 기준은 모든 미션(일별+주별) 합산 주 단위(월~일) */
  M.weekTag = function (ws) {
    var cur = C.weekStart(C.today());
    var diff = Math.round(C.diffDays(ws, cur) / 7);
    if (diff === 0) return '이번 주(진행 중)';
    if (diff === 1) return '지난주';
    if (diff > 1) return diff + '주 전';
    return '예정';
  };
  M.weekRange = function (ymd, tag) {
    var ws = C.weekStart(C.isYmd(ymd) ? ymd : C.today()), we = C.addDays(ws, 6);
    var t = tag || (function () { var d = Math.round(C.diffDays(ws, C.weekStart(C.today())) / 7); return d === 0 ? '이번 주(진행 중)' : (d === 1 ? '지난주' : null); })();
    return { from: ws, to: we, weekStart: ws, weekEnd: we, kind: 'week', label: (t ? t + ' · ' : '') + C.fmtShort(ws) + ' ~ ' + C.fmtShort(we) };
  };
  M.weeksList = function () {
    var cfg = M.cfg();
    var startOf = C.isYmd(cfg.startDate) ? cfg.startDate : C.today();
    var cur = C.weekStart(C.today());
    var w = C.weekStart(startOf < cur ? startOf : cur);
    var out = [], guard = 0;
    while (w <= cur && guard++ < 200) { out.push(w); w = C.addDays(w, 7); }
    return out.reverse(); // 최신 주가 먼저
  };
  /* 1223-14: 연별 벌금 집계 범위 — 선택 연도 YYYY-01-01 ~ YYYY-12-31 (다른 해 기록·정산과 섞이지 않음) */
  M.FINE_YEAR_MIN = 2000;
  M.FINE_YEAR_MAX = 2100;
  M.fineYearRange = function (y) {
    y = Number(y) || Number(C.today().slice(0, 4));
    return { from: y + '-01-01', to: y + '-12-31', label: y + '년', kind: 'year', year: y };
  };
  /* 1225-65: 누적 벌금 집계 범위 — 시작 기준일 ~ 오늘 (연도가 바뀌어도 끊기지 않고 전 기간 합산) */
  M.fineCumRange = function () {
    var cfg = M.cfg(), t = C.today();
    var startOf = C.isYmd(cfg.startDate) ? cfg.startDate : t;
    return { from: startOf, to: t, label: '전체 누적', kind: 'cum', startDate: startOf };
  };
  M.fineYear = function () {
    var y = Number(M.periodYear);
    if (!isFinite(y) || y < M.FINE_YEAR_MIN || y > M.FINE_YEAR_MAX) y = Number(C.today().slice(0, 4));
    M.periodYear = y;
    return y;
  };
  M.setFineYear = function (y) {
    y = Number(y);
    if (!isFinite(y) || y < M.FINE_YEAR_MIN || y > M.FINE_YEAR_MAX) return;
    M.periodYear = y;
    if (C.saveRoute) C.saveRoute();
    if (C.$('app') && C.ui.tab === 'mission') M.render(C.$('app'));
  };
  M.stepFineYear = function (n) { M.setFineYear(M.fineYear() + (Number(n) || 0)); };
  M.periodRange = function (kind, val) {
    var t = C.today();
    if (kind === 'year') return M.fineYearRange(val == null ? M.fineYear() : val);
    if (kind === 'thisweek' || kind === 'week') return M.weekRange(C.weekStart(t), '이번 주(진행 중)');
    if (kind === 'lastweek') return M.weekRange(C.addDays(C.weekStart(t), -7), '지난주');
    if (kind === 'weekpick' && C.isYmd(val)) return M.weekRange(val);
    if (kind === 'pick' && /^\d{4}-\d{2}$/.test(val || '')) {
      var f = val + '-01';
      return { from: f, to: C.monthEnd(f), label: val.slice(0, 4) + '년 ' + (+val.slice(5, 7)) + '월', kind: 'pick' };
    }
    if (kind === 'all' || kind === 'cum') return M.fineCumRange();
    var ms = C.monthStart(t);
    return { from: ms, to: C.monthEnd(ms), label: '이번 달 (' + (+t.slice(5, 7)) + '월)', kind: 'month' };
  };

  M.report = function (period) {
    period = period || M.periodRange('month');
    var cfg = M.cfg();
    var today = C.today();
    var cutoff = C.addDays(today, -1); // 평가가 끝난 마지막 날
    var evalEnd = period.to < cutoff ? period.to : cutoff;
    var users = M.participants();
    var startOf = C.isYmd(cfg.startDate) ? cfg.startDate : today;
    var out = { period: period, cfg: cfg, today: today, evalEnd: evalEnd, startDate: startOf, users: [], totalFine: 0, totalOk: 0, totalFail: 0, buckets: {} };

    M.DEFS.forEach(function (d) {
      var mc = cfg[d.k];
      var from = period.from > startOf ? period.from : startOf;
      var buckets = [], inProg = null;
      if (mc.freq === 'weekly') {
        var w = C.weekStart(from);
        var guard = 0;
        while (guard++ < 600) {
          var we = C.addDays(w, 6);
          if (we > evalEnd) break;
          if (we >= from && w <= evalEnd) buckets.push({ key: w, dates: C.rangeDays(w, we).filter(function (dt) { return dt >= from && dt <= evalEnd; }) });
          w = C.addDays(w, 7);
        }
        var cw = C.weekStart(today), cwe = C.addDays(cw, 6);
        if (today >= startOf && period.from <= today && period.to >= today) {
          inProg = { key: cw, dates: C.rangeDays(cw, cwe).filter(function (dt) { return dt <= today && dt >= startOf && dt >= period.from && dt <= period.to; }) };
        }
      } else {
        if (from <= evalEnd) C.rangeDays(from, evalEnd).forEach(function (dt) { buckets.push({ key: dt, dates: [dt] }); });
        if (today >= startOf && period.from <= today && period.to >= today) inProg = { key: today, dates: [today] };
      }
      out.buckets[d.k] = { buckets: buckets, inProg: inProg, freq: mc.freq };
    });

    users.forEach(function (u) {
      var sets = {};
      M.DEFS.forEach(function (d) { sets[d.k] = M.onTimeDatesWith(d.k, u.key); });
      var row = { key: u.key, name: u.name || u.id, id: u.id, role: u.role, missions: {}, totalFine: 0, totalOk: 0, totalFail: 0 };
      M.DEFS.forEach(function (d) {
        var mc = cfg[d.k], b = out.buckets[d.k], set = sets[d.k];
        var ok = 0, fail = 0;
        var goal = mc.freq === 'weekly' ? mc.weeklyTarget : 1;
        b.buckets.forEach(function (bk) {
          var cnt = 0;
          for (var i = 0; i < bk.dates.length; i++) { if (set[bk.dates[i]]) cnt++; }
          if (mc.freq === 'weekly') {
            /* 1225-56: 주 N회 — 서로 다른 날 N회 이상이면 성공, 부족한 횟수만큼 벌금 */
            var hit = Math.min(cnt, goal);
            ok += hit; fail += Math.max(0, goal - hit);
          } else {
            if (cnt > 0) ok++; else fail++;
          }
        });
        var inProgCnt = 0;
        if (b.inProg) { for (var j = 0; j < b.inProg.dates.length; j++) { if (set[b.inProg.dates[j]]) inProgCnt++; } }
        var inProgOk = mc.freq === 'weekly' ? (inProgCnt >= goal) : (inProgCnt > 0);
        var fine = fail * (Number(mc.fine) || 0);
        row.missions[d.k] = { ok: ok, fail: fail, total: ok + fail, fine: fine, fineAmt: Number(mc.fine) || 0, freq: mc.freq, weeklyTarget: goal, inProgress: !!b.inProg, inProgressOk: inProgOk, inProgressCount: inProgCnt };
        row.totalFine += fine; row.totalOk += ok; row.totalFail += fail;
      });
      out.users.push(row); out.totalFine += row.totalFine; out.totalOk += row.totalOk; out.totalFail += row.totalFail;
    });
    return out;
  };

  /* ---------------- 타이머 (기도 10분) — 1225-72: 00:00부터 올라가는 스톱워치 · 10분 달성 후에도 계속 · 하루 누적 · 1225-87: 10분 도달 순간 진동 1회만(하루 1번) · 10분 넘은 시간도 DB 누적 동기화 · 1225-89: 30분(1800초) 상한 캡 · 자정 넘김에도 리셋 금지 · 15초마다 확정 저장 · 1225-102: 시작 즉시 저장(10분 미만 포함) · 미완료 분리 · 오프라인 대기 큐 ---------------- */
  var TIMER_SEC = 600;
  M.TIMER_SEC = TIMER_SEC;
  M.MAX_SEC = 1800;             // 1225-89: 최대 30분 — 어떤 경우에도 이 값을 넘지 않는다
  M.PERSIST_EVERY_MS = 15000;   // 1225-89: 실행 중 15초마다 localStorage에 elapsedSec 확정 저장
  M.SYNC_EVERY_SEC = 30;
  M.QUEUE_EVERY_MS = 15000;     // 1225-102: 오프라인 대기 큐 주기 재전송 간격
  M.QUEUE_KEY_PREFIX = ('together_pray' + 'er_pending_');
  M.FIN_RETRY_MS = 2000;        // 1225-102: 자정 마무리 재시도 최소 간격(복귀 시 강제 재시도)
  M._lastPersistAt = 0;
  M._capBusy = false;
  M._capFailAt = 0;
  M._prevDayFinalized = {};
  M._finBusy = false;
  M._finFailAt = 0;
  M._lastQueueTickAt = 0;
  M._qFlushP = null;
  M._syncBusyP = null;
  M._lastSyncSec = 0;
  M._syncKey = '';
  M._syncFailAt = 0;
  M._completing = false;
  M._completeFailAt = 0;
  function tkey() { var me = C.auth.me(); return me ? 'together_timer_' + me.key : 'together_timer'; }
  M.prKey = tkey;
  function prTodayStartMs(day) {
    try { return C.parseYmd(day || C.today()).getTime(); } catch (e) { return Date.now() - 86400000; }
  }
  function prGenCid() {
    var rnd = '';
    try { rnd = Math.random().toString(36).slice(2, 8); } catch (e) { rnd = 'x'; }
    return 'pc' + Date.now().toString(36) + rnd;
  }
  function prTempKey(cid) { return 'tmpq_' + cid; }
  M.prTempKey = prTempKey;
  function prFresh(today) { return { date: today || C.today(), elapsedSec: 0, running: false, startedAt: 0, autoSaved: false, vibrated: false, recKey: '', capDone: false, cid: '', carrySec: 0, carryFrom: '', doneQueued: false, cancelDone: false, pendingFinalize: null }; }
  M.prFresh = prFresh;
  /* 저장값 정규화 — 다른 날짜·옛 형식이면 null(새 날 00:00), 자정 넘김·상한(1800초) 초과는 날짜 경계 안전 처리
     1225-102: 자정을 걸쳐 이어받은 carrySec 은 오늘 누적(elapsedSec)에 합산해 하나의 연속 기도로 센다 */
  function prNormalize(raw, today) {
    if (!raw || typeof raw !== 'object' || raw.date !== today) return null;
    var s = prFresh(today);
    var es = Number(raw.elapsedSec);
    if (isFinite(es) && es > 0) s.elapsedSec = Math.min(es, M.MAX_SEC);
    var cs = Number(raw.carrySec);
    if (isFinite(cs) && cs > 0) s.elapsedSec = Math.min(M.MAX_SEC, s.elapsedSec + cs);
    s.autoSaved = !!raw.autoSaved;
    s.vibrated = !!raw.vibrated;
    s.recKey = typeof raw.recKey === 'string' ? raw.recKey : '';
    s.capDone = !!raw.capDone;
    s.cid = typeof raw.cid === 'string' ? raw.cid : '';
    s.doneQueued = !!raw.doneQueued;
    s.cancelDone = !!raw.cancelDone;
    if (raw.pendingFinalize && typeof raw.pendingFinalize === 'object' && C.isYmd(raw.pendingFinalize.prevDate)) {
      var pf = raw.pendingFinalize;
      s.pendingFinalize = {
        prevDate: pf.prevDate,
        prevSec: Math.max(0, Math.min(M.MAX_SEC, Math.floor(Number(pf.prevSec) || 0))),
        recKey: typeof pf.recKey === 'string' ? pf.recKey : '',
        autoSaved: !!pf.autoSaved,
        carryTo: typeof pf.carryTo === 'string' ? pf.carryTo : '',
        cid: typeof pf.cid === 'string' ? pf.cid : ''
      };
    }
    if (raw.running) {
      var st = Number(raw.startedAt), now = Date.now(), dayStart = prTodayStartMs(today);
      if (!isFinite(st) || st <= 0 || st > now) st = now;
      if (st < dayStart) st = dayStart;
      var live = s.elapsedSec + Math.max(0, (now - st) / 1000);
      if (live >= M.MAX_SEC) { s.elapsedSec = M.MAX_SEC; s.running = false; s.startedAt = 0; }
      else { s.running = true; s.startedAt = st; }
    }
    return s;
  }
  /* 1225-89: 자정을 넘긴 진행 중 타이머 — 어제 경과분을 어제 기록으로 마무리 저장한 뒤, 새 날도 00:00부터 running 유지 (절대 끊지 않는다)
     1225-102: 어제 10분에 못 미친(<600) 연속 세션은 그 경과분(carrySec)을 오늘 누적에 이어 붙여
     자정을 걸친 12분(23:55~00:07) 같은 한 세션이 어제 5분 + 오늘 7분으로 쪼개져 둘 다 미달이 되지 않게 한다.
     어제 몫 마무리는 pendingFinalize 로 보존해 실패·세션 미준비 시에도 다음 복귀 때 재시도한다. */
  function prCarryOver(raw, today) {
    var prevDate = String(raw.date || '');
    var now = Date.now(), dayStart = prTodayStartMs(today), prevStart = prTodayStartMs(prevDate);
    var st = Number(raw.startedAt);
    if (!isFinite(st) || st <= 0 || st > now) st = now;
    if (st < prevStart) st = prevStart;
    var prevSec = (Number(raw.elapsedSec) || 0) + Math.max(0, (dayStart - st) / 1000);
    prevSec = Math.max(0, Math.min(M.MAX_SEC, Math.floor(prevSec)));
    var out = prFresh(today);
    out.running = true;
    out.startedAt = dayStart;   // 새 날은 00:00부터 세되 실행 상태 유지
    var carry = (prevSec > 0 && prevSec < TIMER_SEC) ? prevSec : 0;
    out.carrySec = carry;
    if (carry) out.carryFrom = prevDate;
    out.pendingFinalize = {
      prevDate: prevDate, prevSec: prevSec,
      recKey: typeof raw.recKey === 'string' ? raw.recKey : '',
      autoSaved: !!raw.autoSaved,
      carryTo: carry ? today : '',
      cid: typeof raw.cid === 'string' ? raw.cid : ''
    };
    return out;
  }

  /* ---------------- 1225-102: 오프라인 기도 기록 대기 큐 (자동 재동기화) ----------------
     네트워크가 없거나 요청이 실패해도 기도 기록(시작·일시정지·주기·10분 완료·30분 캡·자정 마무리)이
     유실되지 않도록 사용자별 localStorage(대기 큐 키 접두사 M.QUEUE_KEY_PREFIX + me.key)에 clientId 로 묶어 둔다. (Firebase 최상위 경로 아님)
     같은 세션(cid)의 갱신은 같은 큐 항목을 덮어써 중복 POST 를 만들지 않고, 서버 성공 후에만 항목을 지운다. */
  M.prIsOffline = function () {
    try { if (typeof navigator !== 'undefined' && navigator && navigator.onLine === false) return true; } catch (e) {}
    return false;
  };
  function prQueueKey() { var me = (C.auth && C.auth.me) ? C.auth.me() : null; return me ? M.QUEUE_KEY_PREFIX + me.key : ''; }
  M.prPendingKey = prQueueKey;
  M.prQueueGet = function () {
    var k = prQueueKey(); if (!k) return {};
    var q = C.lsGet(k, null);
    return (q && typeof q === 'object' && !Array.isArray(q)) ? q : {};
  };
  M.prQueueSet = function (q) { var k = prQueueKey(); if (!k) return; C.lsSet(k, q || {}); };
  M.prQueueHas = function (cid) { if (!cid) return false; return !!M.prQueueGet()[cid]; };
  function prLocalRec(me, date, key) { return (((C.data.together_mission_prayer || {})[me.key] || {})[date] || {})[key]; }
  function prApplyLocalPatch(me, date, key, payload) {
    try { C.applyLocal('together_mission_prayer/' + me.key + '/' + date + '/' + key, 'PATCH', payload); } catch (e) {}
  }
  function prNotify(me, date) { try { if (C._notifyData && me) C._notifyData('together_mission_prayer/' + me.key + '/' + date); } catch (e) {} }
  function prFindByCid(me, date, cid) {
    var day = ((C.data.together_mission_prayer || {})[me.key] || {})[date] || {};
    for (var k in day) {
      if (k === prTempKey(cid)) continue;
      var r = day[k];
      if (r && typeof r === 'object' && r.clientId === cid) return k;
    }
    return '';
  }
  M.prUpdateOfflineNoteDom = function () {
    try {
      if (typeof document === 'undefined' || !document.getElementById) return;
      var el = document.getElementById('prayerOfflineNote'); if (!el) return;
      var n = Object.keys(M.prQueueGet()).length;
      if (n > 0) { el.textContent = '📴 오프라인 저장 대기 ' + n + '건 · 연결되면 자동 저장돼요'; el.style.display = ''; }
      else { el.style.display = 'none'; }
    } catch (e) {}
  };
  /* 큐 항목 저장(같은 clientId 덮어쓰기) + 아직 서버 키가 없는 세션은 로컬 임시 기록(tmpq_<cid>)으로 즉시 반영 */
  M.prEnqueue = function (entry) {
    var me = (C.auth && C.auth.me) ? C.auth.me() : null;
    if (!me || !entry || !entry.clientId || !C.isYmd(entry.date)) return false;
    var q = M.prQueueGet();
    var prev = q[entry.clientId] || null;
    var e = {
      clientId: entry.clientId,
      date: entry.date,
      sec: Math.max(0, Math.min(M.MAX_SEC, Math.floor(Number(entry.sec) || 0))),
      elapsedSec: Math.max(0, Math.min(M.MAX_SEC, Math.floor(Number(entry.elapsedSec) || 0))),
      startedAt: Number(entry.startedAt) || (prev && prev.startedAt) || 0,
      completedAt: Number(entry.completedAt) || (prev && prev.completedAt) || 0,
      done: !!entry.done,
      late: !!entry.late,
      recKey: typeof entry.recKey === 'string' ? entry.recKey : ((prev && prev.recKey) || ''),
      updatedAt: Date.now()
    };
    if (entry.patchDone !== undefined) e.patchDone = !!entry.patchDone;
    else if (prev && prev.patchDone !== undefined && !e.done) e.patchDone = prev.patchDone;
    if (entry.keepalive) e.keepalive = true;
    if (entry.carriedTo) e.carriedTo = entry.carriedTo;
    else if (prev && prev.carriedTo) e.carriedTo = prev.carriedTo;
    q[e.clientId] = e;
    M.prQueueSet(q);
    if (!e.recKey) {
      var tk = prTempKey(e.clientId);
      var base = 'together_mission_prayer/' + me.key + '/' + e.date;
      var cur = prLocalRec(me, e.date, tk);
      if (cur) {
        prApplyLocalPatch(me, e.date, tk, { sec: e.sec, elapsedSec: e.elapsedSec, done: e.done, late: e.late, completedAt: e.completedAt, updatedAt: e.updatedAt });
      } else if (!prFindByCid(me, e.date, e.clientId)) {
        try { C.applyLocal(base, 'POST', { sec: e.sec, elapsedSec: e.elapsedSec, startedAt: e.startedAt, completedAt: e.completedAt, done: e.done, late: e.late, clientId: e.clientId }, tk); } catch (e0) {}
      }
      if (!prev || prev.done !== e.done) prNotify(me, base);
    }
    try { M.prUpdateOfflineNoteDom(); } catch (e1) {}
    return true;
  };
  function prDropEntry(cid, sentE, me, info) {
    var q = M.prQueueGet();
    var cur = q[cid];
    var sentTs = sentE ? (Number(sentE.updatedAt) || 0) : 0;
    if (cur && sentE && (Number(cur.updatedAt) || 0) > sentTs) {
      if (info && info.posted && info.newKey) {
        cur.recKey = info.newKey; cur.patchDone = false; q[cid] = cur; M.prQueueSet(q);
      }
      try { M.prUpdateOfflineNoteDom(); } catch (e0) {}
      return;
    }
    if (cur) { delete q[cid]; M.prQueueSet(q); }
    try {
      var raw = C.lsGet(tkey(), null);
      if (raw && typeof raw === 'object' && raw.pendingFinalize && raw.pendingFinalize.prevDate === sentE.date && (raw.pendingFinalize.recKey || '') === (sentE.recKey || '')) {
        delete raw.pendingFinalize; C.lsSet(tkey(), raw);
      }
    } catch (e5) {}
    try { M.prUpdateOfflineNoteDom(); } catch (e6) {}
  }
  function prSendEntry(me, e) {
    return Promise.resolve().then(function () {
      if (!e || !e.clientId || !C.isYmd(e.date)) return true;
      if (M.prIsOffline()) return false;
      var cid = e.clientId;
      var base = 'together_mission_prayer/' + me.key + '/' + e.date;
      var recKey = e.recKey || '';
      if (!recKey) {
        var found = prFindByCid(me, e.date, cid);
        if (found) { recKey = found; e = Object.assign({}, e, { recKey: found, patchDone: !!e.done }); }
      }
      var apiOpts = e.keepalive ? { keepalive: true } : undefined;
      if (recKey) {
        var recPath = base + '/' + recKey;
        var rec = prLocalRec(me, e.date, recKey);
        var doneRec = !!(rec && M.prayerRecDone(rec));
        var sendBody;
        if (e.done && e.patchDone) {
          sendBody = { done: true, completedAt: Number(e.completedAt) || Date.now(), late: !!e.late, sec: e.sec, elapsedSec: e.elapsedSec };
        } else if (e.done || doneRec) {
          var sec = e.elapsedSec;
          var payload = { elapsedSec: sec, sec: sec, updatedAt: Date.now() };
          sendBody = payload;
        } else {
          sendBody = { elapsedSec: e.elapsedSec, sec: e.sec, updatedAt: Date.now(), done: false };
          if (e.carriedTo) sendBody.carriedTo = e.carriedTo;
        }
        return C.api(recPath, 'PATCH', sendBody, apiOpts).then(function () {
          try { C.applyLocal(recPath, 'PATCH', sendBody); } catch (e1) {}
          prDropEntry(cid, e, me, { patched: true });
          return true;
        }, function () { return false; });
      }
      /* 서버에 아직 없는 새 기록 — clientId 를 함께 저장해 중복 POST 를 알아볼 수 있게 한다 */
      var body = { sec: e.sec, elapsedSec: e.elapsedSec, startedAt: Number(e.startedAt) || 0, completedAt: Number(e.completedAt) || 0, done: !!e.done, late: !!e.late, clientId: cid };
      return C.api(base, 'POST', body, apiOpts).then(function (res) {
        var newKey = (res && res.name) ? String(res.name) : '';
        if (!newKey) return false;
        var tmp = prTempKey(cid);
        var baseTop = 'together_mission_prayer/' + me.key + '/' + e.date;
        try { C.applyLocal(baseTop + '/' + tmp, 'DELETE', null); } catch (e2) {}
        try { C.applyLocal(baseTop, 'POST', body, newKey); } catch (e3) {}
        /* 1225-102: POST 성공 뒤에만 실제 서버 키를 세션 상태(s2.recKey)에 반영 */
        try {
          var s2 = C.lsGet(tkey(), null);
          if (s2 && typeof s2 === 'object' && s2.date === e.date && s2.cid === cid && s2.recKey !== String(newKey)) { s2.recKey = String(newKey); C.lsSet(tkey(), s2); }
        } catch (e4) {}
        prDropEntry(cid, e, me, { posted: true, newKey: newKey });
        prNotify(me, e.date);
        return true;
      }, function () { return false; });
    });
  }
  M.prFlushQueue = function () {
    if (M._qFlushP) return M._qFlushP;
    var me = (C.auth && C.auth.me) ? C.auth.me() : null;
    if (!me) return Promise.resolve(false);
    var q = M.prQueueGet();
    if (!Object.keys(q).length) return Promise.resolve(true);
    if (M.prIsOffline()) return Promise.resolve(false);
    var done = function (r) { M._qFlushP = null; return r; };
    var run = (async function () {
      var allOk = true;
      for (var pass = 0; pass < 4; pass++) {
        var fresh = M.prQueueGet();
        var ids = Object.keys(fresh);
        if (!ids.length) break;
        var progressed = false, failed = false;
        for (var i = 0; i < ids.length; i++) {
          var cur = M.prQueueGet()[ids[i]];
          if (!cur) continue;
          var r = false;
          try { r = await prSendEntry(me, cur); } catch (er) { r = false; }
          if (!r) { allOk = false; failed = true; break; }
          progressed = true;
        }
        if (failed || !progressed) break;
      }
      return allOk;
    })();
    var p = run.then(done, function () { M._qFlushP = null; return false; });
    M._qFlushP = p;
    return p;
  };
  M.prQueueTick = function (force) {
    var me = (C.auth && C.auth.me) ? C.auth.me() : null; if (!me) return Promise.resolve(false);
    var q = M.prQueueGet(); if (!Object.keys(q).length) return Promise.resolve(true);
    var now = Date.now();
    if (!force && M._lastQueueTickAt && now - M._lastQueueTickAt < M.QUEUE_EVERY_MS) return Promise.resolve(false);
    M._lastQueueTickAt = now;
    return M.prFlushQueue();
  };
  M.prQueueHeartbeat = function (s) {
    if (!s || !s.cid) return;
    var q = M.prQueueGet(); var pend = q[s.cid];
    if (!pend) return;
    var live = Math.min(M.MAX_SEC, Math.floor(M.prElapsedMs() / 1000));
    if (live > (Number(pend.elapsedSec) || 0) || live > (Number(pend.sec) || 0)) {
      M.prEnqueue({ clientId: s.cid, date: s.date, sec: live, elapsedSec: live, startedAt: pend.startedAt, completedAt: pend.completedAt, done: pend.done, late: pend.late, recKey: pend.recKey || '', patchDone: pend.patchDone, carriedTo: pend.carriedTo });
    }
    try { M.prQueueTick(false); } catch (e) {}
  };
  /* 1225-102: 서버 GET 동기화(C.db.load)가 아직 전송되지 않은 대기 큐(임시 기록·미반영 PATCH)를 덮어쓰지 않도록 합친다 */
  M.prMergeServerData = function (srv) {
    var me = (C.auth && C.auth.me) ? C.auth.me() : null;
    if (!me) return srv;
    var q = M.prQueueGet();
    var ids = Object.keys(q);
    if (!ids.length) return srv;
    var out = (srv && typeof srv === 'object') ? srv : {};
    try {
      if (!out[me.key] || typeof out[me.key] !== 'object') out[me.key] = {};
      for (var i = 0; i < ids.length; i++) {
        var e = q[ids[i]]; if (!e || !C.isYmd(e.date)) continue;
        var day = out[me.key][e.date] || (out[me.key][e.date] = {});
        if (e.recKey) {
          var cur = day[e.recKey];
          if (!cur || typeof cur !== 'object') continue;
          cur.sec = e.sec; cur.elapsedSec = e.elapsedSec; cur.done = !!e.done; cur.late = !!e.late;
          if (e.completedAt) cur.completedAt = e.completedAt;
          if (e.carriedTo) cur.carriedTo = e.carriedTo;
        } else {
          var tk = prTempKey(e.clientId);
          day[tk] = { sec: e.sec, elapsedSec: e.elapsedSec, startedAt: e.startedAt || 0, completedAt: e.completedAt || 0, done: !!e.done, late: !!e.late, clientId: e.clientId };
        }
      }
    } catch (er) {}
    return out;
  };
  M.prClearPending = function (pf) {
    try {
      var me = (C.auth && C.auth.me) ? C.auth.me() : null;
      if (!me || !pf) return;
      var raw = C.lsGet(tkey(), null);
      if (raw && typeof raw === 'object' && raw.pendingFinalize && raw.pendingFinalize.prevDate === pf.prevDate && (raw.pendingFinalize.recKey || '') === (pf.recKey || '')) {
        delete raw.pendingFinalize;
        C.lsSet(tkey(), raw);
      }
    } catch (e) {}
  };
  /* 1225-89: 자정에 마무리한 어제 경과분 저장. 1225-102: 대기 큐를 거쳐 보내므로 오프라인·실패에도 유실되지 않는다.
     · recKey 있고 어제 600초 이상: 이미 완료된 기록이면 elapsedSec·sec 만 PATCH, 아직이면 완료(done:true)로 PATCH
     · recKey 있고 600초 미만: 진행 중 기록에 elapsedSec·sec(+carriedTo) PATCH — 오늘로 이어서 계속
     · recKey 없고 600초 이상: 어제 날짜 완료 기록 1건 POST · 600초 미만이면 기록을 만들지 않는다 */
  M.prFinalizePrevDay = function (prevDate, prevSec, recKey, autoSaved, opts) {
    var me = C.auth.me(); if (!me) return Promise.resolve(false);
    prevDate = String(prevDate || '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(prevDate)) return Promise.resolve(false);
    prevSec = Math.max(0, Math.min(M.MAX_SEC, Math.floor(Number(prevSec) || 0)));
    opts = opts || {};
    var tag = me.key + '|' + prevDate + '|' + (recKey || '');
    if (M._prevDayFinalized[tag]) return Promise.resolve(false);
    if (prevSec <= 0) return Promise.resolve(true);
    if (recKey) {
      var cur = prLocalRec(me, prevDate, recKey);
      if (cur && M.prayerRecDone(cur) && M.prayerRecSec(cur) >= prevSec) return Promise.resolve(true);
    } else if (prayerDoneToday(me.key, prevDate)) {
      return Promise.resolve(true);
    }
    if (!recKey && prevSec < TIMER_SEC) return Promise.resolve(true);   // 10분 미만 경과분은 어제 완료 기록을 만들지 않음
    M._prevDayFinalized[tag] = true;
    var cid = opts.cid || ('fin_' + prevDate + '_' + (recKey || 'new'));
    var entry;
    if (recKey) {
      var rec = prLocalRec(me, prevDate, recKey);
      var wasDone = !!(rec && M.prayerRecDone(rec));
      if (prevSec >= TIMER_SEC) {
        entry = {
          clientId: cid, date: prevDate, sec: prevSec, elapsedSec: prevSec, startedAt: 0,
          completedAt: (wasDone && rec && rec.completedAt) ? rec.completedAt : prTodayStartMs(C.today()),
          done: true, late: wasDone && rec ? M.prayerRecLate(prevDate, rec) : M.isLateFor('prayer', prevDate),
          recKey: recKey, patchDone: !wasDone
        };
      } else {
        entry = { clientId: cid, date: prevDate, sec: prevSec, elapsedSec: prevSec, startedAt: 0, completedAt: 0, done: false, late: false, recKey: recKey, patchDone: false, carriedTo: opts.carryTo || C.today() };
      }
    } else {
      entry = { clientId: cid, date: prevDate, sec: prevSec, elapsedSec: prevSec, startedAt: 0, completedAt: prTodayStartMs(C.today()), done: true, late: M.isLateFor('prayer', prevDate), recKey: '', patchDone: true };
    }
    M.prEnqueue(entry);
    return M.prFlushQueue().then(function () {
      var ok = !M.prQueueHas(cid);
      if (!ok) delete M._prevDayFinalized[tag];
      return ok;
    }, function () { delete M._prevDayFinalized[tag]; return false; });
  };
  M.prFlushPending = function (state, force) {
    var s = state;
    if (!s) {
      var me0 = (C.auth && C.auth.me) ? C.auth.me() : null; if (!me0) return Promise.resolve(false);
      s = prNormalize(C.lsGet(tkey(), null), C.today());
    }
    var pf = s && s.pendingFinalize;
    if (!pf) return Promise.resolve(false);
    if (!(C.auth && C.auth.me())) return Promise.resolve(false);
    if (M._finBusy) return Promise.resolve(false);
    if (!force && M._finFailAt && Date.now() - M._finFailAt < M.FIN_RETRY_MS) return Promise.resolve(false);
    M._finBusy = true;
    return Promise.resolve(M.prFinalizePrevDay(pf.prevDate, pf.prevSec, pf.recKey, pf.autoSaved, { carryTo: pf.carryTo, cid: pf.cid })).then(function (ok) {
      M._finBusy = false;
      if (ok) { M._finFailAt = 0; M.prClearPending(pf); }
      else { M._finFailAt = Date.now(); }
      return ok;
    }, function () { M._finBusy = false; M._finFailAt = Date.now(); return false; });
  };
  M.prRetryFinalize = function (force) { return M.prFlushPending(null, force !== false); };
  /* 오늘(YYYY-MM-DD) 기준 상태 — 날짜가 바뀌면: 진행 중이었으면 어제를 마무리하고 새 날도 running 유지, 아니면 새 날 00:00
     1225-102: 로그인/세션(C.auth.me)이 아직 준비되지 않았으면 저장 상태를 덮어쓰지 않고 그대로 보존한다 */
  M.prState = function () {
    var today = C.today();
    var me = (C.auth && C.auth.me) ? C.auth.me() : null;
    if (!me) {
      var rawN = C.lsGet('together_timer', null);
      var sn = prNormalize(rawN, today);
      return sn || prFresh(today);
    }
    var raw = C.lsGet(tkey(), null);
    var s = prNormalize(raw, today);
    if (!s) {
      if (raw && typeof raw === 'object' && raw.running && C.isYmd(raw.date) && raw.date < today) {
        s = prCarryOver(raw, today);
        C.lsSet(tkey(), s);
      } else {
        s = prFresh(today);
        if (raw !== null) C.lsSet(tkey(), s);
      }
    }
    if (s.pendingFinalize) { try { M.prFlushPending(s, false); } catch (e) {} }
    return s;
  };
  M.prSave = function (s) {
    var me = (C.auth && C.auth.me) ? C.auth.me() : null;
    if (!me) return prNormalize(s, C.today()) || prFresh(C.today());
    var today = C.today();
    var out = prFresh(today);
    out.elapsedSec = Math.max(0, Math.min(M.MAX_SEC, Math.round((Number(s && s.elapsedSec) || 0) * 1000) / 1000));
    out.running = !!(s && s.running);
    out.startedAt = out.running ? Math.max(0, Number(s.startedAt) || Date.now()) : 0;
    out.autoSaved = !!(s && s.autoSaved);
    out.vibrated = !!(s && s.vibrated);
    out.recKey = (s && typeof s.recKey === 'string') ? s.recKey : '';
    out.capDone = !!(s && s.capDone);
    out.cid = (s && typeof s.cid === 'string') ? s.cid : '';
    out.carrySec = Math.max(0, Math.min(M.MAX_SEC, Number(s && s.carrySec) || 0));
    out.carryFrom = (s && typeof s.carryFrom === 'string') ? s.carryFrom : '';
    out.doneQueued = !!(s && s.doneQueued);
    out.cancelDone = !!(s && s.cancelDone);
    out.pendingFinalize = (s && s.pendingFinalize && typeof s.pendingFinalize === 'object') ? s.pendingFinalize : null;
    C.lsSet(tkey(), out);
    return out;
  };
  /* 현재까지 누적 ms — 실행 중이면 startedAt부터 지난 시간을 즉시 더한다 (00:00부터 증가 · 1225-89: 1800초 상한) */
  M.prElapsedMs = function () {
    var s = M.prState();
    var sec = Math.min(M.MAX_SEC, Math.max(0, Number(s.elapsedSec) || 0));
    if (s.running) sec = Math.min(M.MAX_SEC, sec + Math.max(0, (Date.now() - s.startedAt) / 1000));
    return Math.max(0, sec * 1000);
  };
  M.prElapsedSec = function () { return Math.floor(M.prElapsedMs() / 1000); };
  function fmtElapsed(sec) {
    sec = Math.max(0, Math.floor(Number(sec) || 0));
    var h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
    if (h > 0) return h + ':' + ('0' + m).slice(-2) + ':' + ('0' + s).slice(-2);
    return ('0' + m).slice(-2) + ':' + ('0' + s).slice(-2);
  }
  M.fmtElapsed = fmtElapsed;
  function prStateText(s, sec) {
    if (sec >= M.MAX_SEC) return '30분 최대 · 완료';   // 1225-89: 상한 도달 — 추가 문구 없이 짧게
    if (sec >= TIMER_SEC) return s.running ? '10분 달성! 계속 기도 중 · 그만할 때 일시정지를 누르세요' : '일시정지 · 10분 달성';
    if (s.running) return '진행 중 · 끌 때까지 계속 기록돼요';
    if (sec > 0) return '일시정지';
    return '시작을 누르면 오늘 기도 시간이 올라갑니다';
  }
  M.prStateText = prStateText;
  function prBadgeHtml(sec) {
    sec = Math.min(M.MAX_SEC, Math.max(0, Number(sec) || 0));   // 1225-89: 1800초에서 더 이상 커지지 않는다
    if (sec < TIMER_SEC) return '';
    return '<span class="pr-badge done" id="prDoneBadge">10분 달성! 계속 기도 중</span>' +
      '<span class="pr-badge over" id="prOverBadge">+' + fmtElapsed(sec - TIMER_SEC) + ' 초과</span>';
  }
  M.prBadgeHtml = prBadgeHtml;
  function prPct(sec) { return Math.min(100, Math.max(0, (sec / TIMER_SEC) * 100)); }
  /* 버튼 조작 뒤: 열린 시트·요약 카드의 시간 표시를 맞춘다 (전체 탭 재렌더 없음) */
  function syncTimerViews() {
    if (M.sheetKey === 'prayer') M.renderSheetBody();
    if (C.ui && C.ui.tab === 'mission' && (C.ui.mView || 'mine') === 'mine' && C.$('app')) M.render(C.$('app'));
    M.prTick();
  }
  /* 1225-102: 시작 즉시 기록 저장 — 10분을 기다리지 않고 POST(진행 중·done:false), 이미 recKey 있으면 같은 기록만 PATCH 로 이어 갱신 */
  M.prTouchRecord = function () {
    var me = (C.auth && C.auth.me) ? C.auth.me() : null;
    if (!me) return Promise.resolve(false);
    var s = M.prState();
    if (!s.cid) { s.cid = prGenCid(); s = M.prSave(s); }
    var day = s.date || C.today();
    if (s.recKey) {
      M._lastSyncSec = 0; M._syncKey = '';
      return M.prSyncElapsed(true, { any: true });
    }
    var q = M.prQueueGet();
    var pend = q[s.cid];
    if (!pend && prayerDoneToday(me.key, day)) return Promise.resolve(false);
    var sec = Math.floor(M.prElapsedMs() / 1000);
    var entry;
    if (pend) {
      entry = { clientId: s.cid, date: day, sec: sec, elapsedSec: sec, startedAt: pend.startedAt || s.startedAt || Date.now(), completedAt: pend.completedAt || 0, done: !!pend.done, late: !!pend.late, recKey: pend.recKey || '', patchDone: pend.patchDone, carriedTo: pend.carriedTo };
    } else {
      entry = { clientId: s.cid, date: day, sec: sec, elapsedSec: sec, startedAt: s.startedAt || Date.now(), completedAt: 0, done: false, late: false, recKey: '', patchDone: false };
    }
    M.prEnqueue(entry);
    return M.prFlushQueue().then(function () { return !M.prQueueHas(s.cid); }, function () { return false; });
  };
  M.prStart = function () {
    M.askNotifyPermission();    // 브라우저 알림 권한(미결정이면 조용히 요청) — 소리·진동은 울리지 않는다
    var s = M.prState();
    if (s.running) return;
    if (M.prElapsedSec() >= M.MAX_SEC) return;   // 1225-89: 30분 상한 도달 뒤에는 다시 올라가지 않는다
    if (s.cancelDone) { s.cancelDone = false; s.autoSaved = false; }
    s.running = true; s.startedAt = Date.now();
    M._lastPersistAt = 0;
    s = M.prSave(s);
    M.startTicker(); syncTimerViews(); M.prTick();
    try { M.prTouchRecord(); } catch (e) {}
  };
  M.prPause = function () {
    var s = M.prState(); if (!s.running) return;
    var add = Math.max(0, (Date.now() - s.startedAt) / 1000);
    s.elapsedSec = Math.min(M.MAX_SEC, (Number(s.elapsedSec) || 0) + add);   // 1225-89: 30분 상한
    s.running = false; s.startedAt = 0;
    M._lastPersistAt = 0;
    s = M.prSave(s);
    syncTimerViews();
    M.prTick();
    if (s.elapsedSec >= M.MAX_SEC) { try { M.prCapComplete(); } catch (e) {} }   // 1225-89: 1800초에서 직접 멈추면 그대로 캡 완료 처리
    if (s.recKey || (s.cid && M.prQueueHas(s.cid))) { try { M.prSyncElapsed(true); } catch (e) {} }   // 1225-102: 일시정지 즉시(10분 미만 포함) 기록 동기화
  };
  /* 초기화는 2단계 확인 — 취소하면 시간·상태 그대로, 확인할 때만 00:00 정지 (DB 완료 기록은 그대로) */
  M.prReset = function () {
    var sec = M.prElapsedSec();
    var msg = '오늘 누적 기도 시간(' + fmtElapsed(sec) + ')을 00:00으로 초기화할까요?';
    if (C.modal) {
      C.modal('기도 시간 초기화',
        '<p class="confirm-msg" id="prResetMsg">' + C.esc(msg) + '</p>' +
        '<div class="modal-actions"><button type="button" class="btn ghost" id="prResetCancel" onclick="TG.missions.prResetCancel()">취소</button>' +
        '<button type="button" class="btn danger" id="prResetOk" onclick="TG.missions.prResetConfirm()">초기화</button></div>');
      var bc = C.$('prResetCancel'); if (bc) bc.onclick = function () { M.prResetCancel(); };
      var bo = C.$('prResetOk'); if (bo) bo.onclick = function () { M.prResetConfirm(); };
    } else if (window.confirm && window.confirm(msg)) {
      M.prResetConfirm();
    }
  };
  M.prResetCancel = function () { try { C.closeModal(); } catch (e) {} };
  M.prResetConfirm = function () {
    try { C.closeModal(); } catch (e) {}
    M.prResetDo();
  };
  M.prResetDo = function () {
    M._lastSyncSec = 0; M._syncKey = ''; M._syncFailAt = 0;   // 1225-87: 로컬 타이머만 초기화 (DB 완료 기록·recKey 동기화 중단)
    M._lastPersistAt = 0; M._capBusy = false;
    var prev = null; try { prev = M.prState(); } catch (e0) {}
    var f = prFresh(C.today());
    if (prev && prev.pendingFinalize) f.pendingFinalize = prev.pendingFinalize;   // 1225-102: 자정 마무리 재시도 보존
    M.prSave(f);
    syncTimerViews();
    M.prTick();
  };
  M.askNotifyPermission = function () {
    try {
      if (typeof Notification === 'undefined') return false;
      if (Notification.permission === 'default' && Notification.requestPermission) {
        var p = Notification.requestPermission(function () {});
        if (p && p.catch) p.catch(function () {});
        return true;
      }
    } catch (e) {}
    return false;
  };
  M.showBrowserNotification = function (day) {
    try {
      if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return false;
      var title = '🙏 기도 10분 달성!';
      var opts = { body: '오늘의 기도 10분 미션이 자동 기록되었습니다. 계속 기도 중이에요.', requireInteraction: true, tag: 'together-prayer-done', renotify: false, vibrate: [250], silent: false, icon: new URL('icon-512.png', window.location.href).href, badge: new URL('badge-handshake.svg', window.location.href).href, data: { tab: 'mission', subtab: 'mine', open: 'prayer' } };
      var fallback = function () { try { new Notification(title, opts); } catch (e) {} };
      if (navigator.serviceWorker && navigator.serviceWorker.ready && navigator.serviceWorker.ready.then) {
        navigator.serviceWorker.ready.then(function (reg) {
          try { if (reg && reg.showNotification) reg.showNotification(title, opts); else fallback(); } catch (e) { fallback(); }
        }).catch(fallback);
        return true;
      }
      fallback();
      return true;
    } catch (e) { return false; }
  };
  /* 1225-102: 오늘 '완료' 기록이 있는지 — 진행 중·10분 미만(done:false/600초 미만) 기록은 세지 않는다 */
  function prayerDoneToday(ukey, day) {
    var d = ((C.data.together_mission_prayer || {})[ukey] || {})[day] || {};
    for (var k in d) if (d[k] && M.prayerRecDone(d[k])) return true;
    return false;
  }
  M.prayerDoneToday = prayerDoneToday;
  function refreshPrayerAfterComplete() {
    if (C.ui && C.ui.tab === 'mission' && C.ui.mView === 'mine' && C.$('app')) M.render(C.$('app'));
    else if (C.ui && C.ui.tab === 'home' && C.$('app') && C.home && C.home.render) C.home.render(C.$('app'));
    if (M.sheetKey === 'prayer') M.renderSheetBody();
    M.prTick();
  }
  /* 1225-87: 10분 도달 순간 진동 1회만 — 하루 1번(s.vibrated) · 미지원·실패 시 조용히 무시 */
  function prVibrateOnce() {
    try {
      if (typeof navigator !== 'undefined' && navigator && typeof navigator.vibrate === 'function') navigator.vibrate([250]);
    } catch (e) {}
  }
  M.prVibrateOnce = prVibrateOnce;
  M.prUpdateDurDom = function (date, pk, sec) {
    try {
      if (typeof document === 'undefined' || !document.querySelectorAll) return;
      var rows = document.querySelectorAll('.pr-rec');
      var txt = M.fmtPrayerDuration(sec);
      for (var i = 0; i < rows.length; i++) {
        if (rows[i].getAttribute('data-date') !== date || rows[i].getAttribute('data-pk') !== pk) continue;
        var d = rows[i].querySelector('.pr-dur');
        if (d) { d.textContent = txt; d.setAttribute('data-sec', String(sec)); }
      }
    } catch (e) {}
  };
  /* 1225-102: 기록 동기화(대기 큐 경유) — 10분 미만 진행 중 기록도 일시정지·주기·숨김/종료 시 PATCH 로 저장.
     1225-87: 10분 이후 계속 기도한 시간은 이번에 막 만든 본인 기록(s.recKey)에만 PATCH (기존 등록 기록은 절대 건드리지 않음) */
  M.prSyncElapsed = function (force, opts) {
    opts = opts || {};
    var me = (C.auth && C.auth.me) ? C.auth.me() : null;
    if (!me) return Promise.resolve(false);
    var s = M.prState();
    if (!s.date) return Promise.resolve(false);
    var q = M.prQueueGet();
    var pend = s.cid ? q[s.cid] : null;
    var recKey = s.recKey || (pend && pend.recKey) || '';
    var rec = recKey ? prLocalRec(me, s.date, recKey) : null;
    if (!recKey && !pend) return Promise.resolve(false);
    if (recKey && !rec && !pend) return Promise.resolve(false);
    /* 1225-87 경로 규칙: var recPath = 'together_mission_prayer/' + me.key + '/' + s.date + '/' + s.recKey; (1225-102 prSendEntry 가 같은 경로를 만든다) */
    var sec = Math.floor(M.prElapsedMs() / 1000);
    var doneRec = !!((rec && M.prayerRecDone(rec)) || (pend && pend.done));
    var key = s.date + '|' + (recKey || ('q:' + (s.cid || '')));
    if (M._syncKey !== key) { M._syncKey = key; M._lastSyncSec = 0; }
    var last = Number(M._lastSyncSec) || 0;
    if (!opts.any && sec <= last) return Promise.resolve(false);
    if (!force && !opts.any && sec - last < M.SYNC_EVERY_SEC) return Promise.resolve(false);
    if (M._syncBusyP) {
      if (!force && !opts.any) return Promise.resolve(false);
      var prevP = M._syncBusyP;
      return prevP.then(function () { return M.prSyncElapsed(force, opts); }, function () { return M.prSyncElapsed(force, opts); });
    }
    var cid = s.cid || (pend && pend.clientId) || '';
    if (!cid) { cid = prGenCid(); s.cid = cid; s = M.prSave(s); }
    var entry;
    if (doneRec) {
      var base0 = rec || {};
      entry = {
        clientId: cid, date: s.date, sec: sec, elapsedSec: sec,
        startedAt: base0.startedAt || (pend && pend.startedAt) || s.startedAt || 0,
        completedAt: base0.completedAt || (pend && pend.completedAt) || 0,
        done: true,
        late: base0.late !== undefined ? !!base0.late : !!(pend && pend.late),
        recKey: recKey, patchDone: false
      };
      if (!entry.completedAt) entry.completedAt = Date.now();
    } else {
      entry = {
        clientId: cid, date: s.date, sec: sec, elapsedSec: sec,
        startedAt: (pend && pend.startedAt) || s.startedAt || Date.now(),
        completedAt: 0, done: false, late: false, recKey: recKey, patchDone: false
      };
    }
    if (opts.keepalive) entry.keepalive = true;
    M.prEnqueue(entry);
    var pr = M.prFlushQueue();
    var outer = pr.then(function () {
      var ok = !M.prQueueHas(cid);
      M._syncFailAt = ok ? 0 : Date.now();
      M._lastSyncSec = sec;
      try { M.refreshPrayerTotalsDom(); } catch (e) {}
      try { M.prUpdateDurDom(s.date, recKey || prTempKey(cid), sec); } catch (e2) {}
      if (M._syncBusyP === outer) M._syncBusyP = null;
      return ok;
    }, function () {
      M._syncFailAt = Date.now();
      if (M._syncBusyP === outer) M._syncBusyP = null;
      return false;
    });
    M._syncBusyP = outer;
    return outer;
  };
  /* 열린 기도 팝업의 연간 누적 카드 숫자만 가볍게 갱신 (전체 재렌더 없음) */
  M.refreshPrayerTotalsDom = function () {
    var me = C.auth.me(); if (!me) return;
    var ys = M.prayerYearStatsLive(me);
    var c = C.$('prayerYearCount'), t = C.$('prayerYearTime'), r = C.$('prayerYearRecords');
    if (c) c.textContent = ys.count + '회';
    if (t) t.textContent = M.fmtPrayerDuration(ys.totalSec);
    if (r) r.textContent = '기도 완료 기록 ' + ys.records + '건 · 하루에 여러 번 완료해도 인정은 1회';
  };
  /* 10:00(600초) 도달 시 1회 자동 완료 저장 — 타이머는 절대 멈추지 않는다 (running === true 유지)
     1225-87: 진동은 이 순간 하루 1번만 · sec/elapsedSec 에 실제 경과 초 저장 · 새 기록 키를 s.recKey 에 보관
     1225-102: 시작 때 만든 같은 기록(s.recKey)에 완료(done:true)를 PATCH 로 반영(새 키 POST 금지 · recKey 없을 때만 안전망 POST).
               autoSaved 는 서버 성공 후에만 저장하고, 진행 중 중복 방지는 메모리 플래그(_completing)로만 한다.
               오프라인이면 대기 큐에 완료 상태(done:true)를 남기고 연결되면 자동 전송한다. */
  M.prAutoComplete = async function () {
    if (M._completing) return false;
    var s = M.prState();
    if (M.prElapsedSec() < TIMER_SEC) { if (M._completeFailAt) M._completeFailAt = 0; return false; }
    if (s.autoSaved) return false;
    if (M._completeFailAt && Date.now() - M._completeFailAt < 5000) return false;
    var me = C.auth.me(); if (!me) return false;
    var day = s.date, cid = s.cid || '';
    var pend = cid ? M.prQueueGet()[cid] : null;
    /* 오늘 이미 완료 기록이 있고 이번 세션의 대기 항목도 없으면 중복 저장·중복 알림 없이 완료 배지만 유지 */
    if (prayerDoneToday(me.key, day) && !pend) {
      s.autoSaved = true; M.prSave(s);
      refreshPrayerAfterComplete();
      return false;
    }
    M._completing = true;
    var curSec = Math.max(TIMER_SEC, Math.min(M.MAX_SEC, Math.floor(M.prElapsedSec())));   // 1225-89: 1800초 상한
    if (!cid) { cid = prGenCid(); s.cid = cid; M.prSave(s); }
    if (!s.vibrated) {                 // 1225-87: 10분 도달 순간 하루 1번만 진동 (반복 진동 없음)
      s.vibrated = true; M.prSave(s);
      prVibrateOnce();
    }
    var posted = false, prLate = false, recKey = s.recKey || (pend && pend.recKey) || '';
    try {
      prLate = M.isLateFor('prayer', day);
      var rec = recKey ? prLocalRec(me, day, recKey) : null;
      if (recKey && !rec) { recKey = ''; }   // 취소된 기록 등 — 새로 저장
      if (!recKey) {
        var postBody = { sec: curSec, completedAt: Date.now(), late: prLate, elapsedSec: curSec };
        M.prEnqueue({ clientId: cid, date: day, sec: postBody.sec, elapsedSec: postBody.elapsedSec, startedAt: (pend && pend.startedAt) || s.startedAt || postBody.completedAt, completedAt: postBody.completedAt, done: true, late: postBody.late, recKey: '', patchDone: true });
      } else {
        var alreadyDone = M.prayerRecDone(rec);
        M.prEnqueue({ clientId: cid, date: day, sec: curSec, elapsedSec: curSec, startedAt: rec.startedAt || (pend && pend.startedAt) || s.startedAt || Date.now(), completedAt: alreadyDone && rec.completedAt ? rec.completedAt : Date.now(), done: true, late: alreadyDone ? M.prayerRecLate(day, rec) : prLate, recKey: recKey, patchDone: !alreadyDone });
      }
      await M.prFlushQueue();
      var synced = !M.prQueueHas(cid);
      if (synced) {
        var s2 = M.prState();
        s2.autoSaved = true; s2.doneQueued = false; M.prSave(s2);
        var rk2 = s2.recKey || recKey;
        M._syncKey = day + '|' + rk2;
        M._lastSyncSec = curSec;
        M._completeFailAt = 0;
        posted = true;
        if (prLate) C.toast('읽음 기록 완료 (자정 이후 지각 체크 · 벌금은 부과됩니다)', 'info');
        else C.toast('🙏 기도 10분 달성! 계속 기도 중이에요', 'success');
        M.showBrowserNotification(day);
      } else {
        M._completeFailAt = Date.now();
        var s3 = M.prState();
        if (!s3.doneQueued) {
          s3.doneQueued = true; M.prSave(s3);
          C.toast('📴 오프라인 저장 대기 — 연결되면 10분 완료 기록이 자동 저장됩니다.', 'info');
        }
      }
    } catch (e) {
      M._completeFailAt = Date.now();
    } finally {
      M._completing = false;
      refreshPrayerAfterComplete();
    }
    return posted;
  };
  /* 1225-89: 1800초(30분) 상한 도달 — 조용히 자동 종료 (진동·토스트·새 배지 없음)
     이미 만든 기록(s.recKey)이 있으면 그 기록만 elapsedSec·sec=1800 으로 PATCH(아직 완료 전이면 done:true 도 함께),
     없으면 sec=1800 인 완료 기록 1건 생성. 1225-102: 대기 큐를 거쳐 오프라인에서도 유실되지 않는다. */
  M.prCapComplete = async function () {
    if (M._capBusy) return false;
    var s = M.prState();
    if (M.prElapsedSec() < M.MAX_SEC) return false;
    if (s.capDone) return false;
    if (M._capFailAt && Date.now() - M._capFailAt < 5000) return false;
    var me = C.auth.me(); if (!me) return false;
    M._capBusy = true;
    var ok = false;
    var day = s.date || C.today();
    var finalSec = M.MAX_SEC;
    try {
      var cid = s.cid || '';
      if (s.recKey) {
        var rec = prLocalRec(me, day, s.recKey);
        var wasDone = !!(rec && M.prayerRecDone(rec));
        if (!cid) { cid = prGenCid(); s.cid = cid; s = M.prSave(s); }
        M.prEnqueue({ clientId: cid, date: day, sec: finalSec, elapsedSec: finalSec, startedAt: (rec && rec.startedAt) || s.startedAt || 0, completedAt: wasDone && rec.completedAt ? rec.completedAt : Date.now(), done: true, late: wasDone && rec ? M.prayerRecLate(day, rec) : M.isLateFor('prayer', day), recKey: s.recKey, patchDone: !wasDone });
        await M.prFlushQueue();
        ok = !M.prQueueHas(cid);
      } else if (!prayerDoneToday(me.key, day)) {
        if (!cid) { cid = prGenCid(); s.cid = cid; s = M.prSave(s); }
        var prLate = M.isLateFor('prayer', day);
        M.prEnqueue({ clientId: cid, date: day, sec: finalSec, elapsedSec: finalSec, startedAt: s.startedAt || 0, completedAt: Date.now(), done: true, late: prLate, recKey: '', patchDone: true });
        await M.prFlushQueue();
        ok = !M.prQueueHas(cid);
      } else {
        ok = true;
      }
      M._capFailAt = ok ? 0 : Date.now();
      var s2 = M.prState();
      s2.elapsedSec = finalSec; s2.running = false; s2.startedAt = 0; s2.carrySec = 0;
      if (ok) { s2.autoSaved = true; s2.capDone = true; }
      M.prSave(s2);
      M._lastPersistAt = 0;
      try { M.refreshPrayerTotalsDom(); } catch (e4) {}
    } finally { M._capBusy = false; }
    try { M.prTick(); } catch (e5) {}
    return ok;
  };
  /* 1225-89: 실행 중 15초마다 현재 elapsedSec를 확정 계산해 localStorage에 저장 (탭·백그라운드가 죽어도 타임라인 유지)
     1225-102: 오프라인 대기 항목도 같은 간격으로 최신 경과 시간으로 갱신하고, 연결돼 있으면 재전송을 시도한다 */
  M.prPersistTick = function () {
    var s = M.prState();
    if (!s.running) { M._lastPersistAt = 0; return false; }
    var now = Date.now();
    if (!M._lastPersistAt) { M._lastPersistAt = now; return false; }
    if (now - M._lastPersistAt < M.PERSIST_EVERY_MS) return false;
    var live = Math.min(M.MAX_SEC, (Number(s.elapsedSec) || 0) + Math.max(0, (now - s.startedAt) / 1000));
    s.elapsedSec = live; s.startedAt = now;
    s = M.prSave(s);
    M._lastPersistAt = now;
    try { M.prQueueHeartbeat(s); } catch (e) {}
    return true;
  };
  /* 틱: 전체 탭 DOM을 다시 그리지 않고 타이머 숫자·진행률·배지 textContent만 직접 갱신 (벅벅임 0) */
  M.prTick = function () {
    /* 1225-108: 자정을 넘기면(날짜가 바뀌면) 어제 체크한 기도 제목을 자동 전체해제 */
    try { M.ptDayTick(); } catch (ePt0) {}
    var s = M.prState();
    var sec = M.prElapsedSec();
    var txt = fmtElapsed(sec);
    var done = sec >= TIMER_SEC;
    var el = C.$('prTimer');
    if (el) {
      if (el._lastTxt !== txt) { el.textContent = txt; el._lastTxt = txt; }
      var tcls = 'timer' + (done ? ' done' : '');
      if (el.className !== tcls) el.className = tcls;
    }
    var badge = C.$('missionPrayerTime');
    if (badge && badge._lastTxt !== txt) { badge.textContent = txt; badge._lastTxt = txt; }
    var st = C.$('prTimerState');
    if (st) {
      var stTxt = prStateText(s, sec);
      if (st._lastTxt !== stTxt) { st.textContent = stTxt; st._lastTxt = stTxt; }
    }
    var fill = C.$('prProgressFill');
    if (fill) {
      var w = prPct(sec).toFixed(1) + '%';
      if (fill._lastW !== w) { fill.style.width = w; fill._lastW = w; }
      var fcls = 'pr-progress-fill' + (done ? ' done' : '');
      if (fill.className !== fcls) fill.className = fcls;
    }
    var badges = C.$('prBadges');
    if (badges) {
      var bHtml = prBadgeHtml(sec);
      if (badges._lastHtml !== bHtml) { badges.innerHTML = bHtml; badges._lastHtml = bHtml; }
    }
    var bS = C.$('prStartBtn'), bP = C.$('prPauseBtn');
    if (bS) {
      var sTxt = s.running ? '기도 중' : (sec >= M.MAX_SEC ? '완료' : (sec > 0 ? '계속' : '시작'));
      if (bS.textContent !== sTxt) bS.textContent = sTxt;
      bS.disabled = !!s.running || sec >= M.MAX_SEC;
    }
    if (bP) bP.disabled = !s.running;
    if (sec >= M.MAX_SEC) {
      /* 1225-89: 1800초 도달 — 어떤 경우에도 더 올라가지 않고 자동 종료(완료 기록 1800으로 마무리) */
      if (!s.capDone && !M._capBusy) { try { M.prCapComplete(); } catch (e) {} }
    }
    else if (done && !s.autoSaved) { try { M.prAutoComplete(); } catch (e) {} }
    else if (done && s.autoSaved) {
      /* 1225-102: autoSaved 를 저장했는데 완료 기록이 실제로 서버/로컬에 없는 비정상 상태면 자동 재시도 */
      try {
        var meR = (C.auth && C.auth.me) ? C.auth.me() : null;
        if (meR && !M._completing) {
          var recR = s.recKey ? prLocalRec(meR, s.date, s.recKey) : null;
          var savedDone = s.recKey ? !!(recR && M.prayerRecDone(recR)) : prayerDoneToday(meR.key, s.date);
          if (!savedDone && !s.cancelDone && !s.cid) {
            s.autoSaved = false; M.prSave(s);
            M._completeFailAt = 0;
            try { M.prAutoComplete(); } catch (e2) {}
          } else if (!savedDone && !s.cancelDone && s.cid && M.prQueueHas(s.cid)) {
            s.autoSaved = false; M.prSave(s);
            M._completeFailAt = 0;
            try { M.prAutoComplete(); } catch (e3) {}
          } else if (!savedDone && !s.cancelDone && s.cid) {
            s.autoSaved = false; M.prSave(s);
            M._completeFailAt = 0;
            try { M.prAutoComplete(); } catch (e4) {}
          }
        }
      } catch (e5) {}
      if (s.recKey && s.running) { try { M.prSyncElapsed(false); } catch (e) {} }   // 1225-87: 30초마다 10분 초과 시간 동기화
    }
    else if (s.running && (s.recKey || (s.cid && M.prQueueHas(s.cid)))) { try { M.prSyncElapsed(false); } catch (e) {} }   // 1225-102: 10분 미만 진행 중 기록도 주기 동기화
    try { if (M.prQueueGet && Object.keys(M.prQueueGet()).length) M.prQueueTick(false); } catch (e6) {}
    /* 1225-87: 이번에 만든 기록의 기도 시간은 실시간으로, 연간 누적 카드도 같이 올라간다 (오늘·이번 주 목록의 같은 기록 모두) */
    var liveEls = (typeof document !== 'undefined' && document.querySelectorAll) ? document.querySelectorAll('.pr-live-dur') : [];
    for (var li = 0; li < liveEls.length; li++) {
      var dTxt = M.fmtPrayerDuration(sec);
      if (liveEls[li]._lastTxt !== dTxt) { liveEls[li].textContent = dTxt; liveEls[li]._lastTxt = dTxt; }
    }
    var liveHm = (typeof document !== 'undefined' && document.querySelectorAll) ? document.querySelectorAll('.pr-live-hm') : [];
    for (var hi = 0; hi < liveHm.length; hi++) {
      var hTxt = fmtElapsed(sec) + ' · ' + (s.running ? '진행 중' : '미달');
      if (liveHm[hi]._lastTxt !== hTxt) { liveHm[hi].textContent = hTxt; liveHm[hi]._lastTxt = hTxt; }
    }
    if (s.recKey && C.$('prayerYearTime') && M._yearTickSec !== sec) {
      M._yearTickSec = sec;
      try { M.refreshPrayerTotalsDom(); } catch (e) {}
    }
  };
  M.startTicker = function () {
    if (M._ticker) return;
    M._ticker = setInterval(function () {
      var s = M.prState();
      if (!s.running) {
        /* 1225-89: 틱 중에 1800초 상한에 닿아 멈춘 경우에도 캡 완료 처리는 이어서 */
        if (s.elapsedSec >= M.MAX_SEC && !s.capDone && !M._capBusy) { try { M.prCapComplete(); } catch (e) {} }
        M._lastPersistAt = 0;
        return;
      }
      M.prPersistTick();
      M.prTick();
    }, 300);
  };
  M.resumeTimer = function () {
    var s = M.prState();
    /* 1225-102: 복귀·온라인 시 밀린 자정 마무리와 오프라인 대기 큐를 즉시 재전송 · 1225-103: 다른 미션 대기 큐도 즉시 */
    try { M.prFlushPending(null, true); } catch (e0) {}
    try { M.prQueueTick(true); } catch (e1) {}
    try { M.mqQueueTick(true); } catch (e1c) {}
    /* 1225-108: 포그라운드 복귀 시 어제 체크한 기도 제목 자동 전체해제 */
    try { M.resetStalePrayerTitles(); } catch (e1d) {}
    if (s.running) { M.startTicker(); M.prTick(); }
    else if (s.elapsedSec >= M.MAX_SEC && !s.capDone && !M._capBusy) { try { M.prCapComplete(); } catch (e) {} }
  };
  M.prOnLogin = function () {
    try { M.prFlushPending(null, true); } catch (e0) {}
    try { M.prQueueTick(true); } catch (e1) {}
    try { M.mqQueueTick(true); } catch (e1b) {}
    /* 1225-108: 로그인·앱 진입 후 어제 체크한 기도 제목 자동 전체해제 */
    try { M.resetStalePrayerTitles(); } catch (e1c) {}
    try { M.prTick(); } catch (e2) {}
  };

  /* ---------------- 1225-103: 나머지 미션 오프라인 대기 큐 (자동 재동기화) ----------------
     기도(1225-102 · 기도 전용 대기 큐)와 별도로, 성경읽기(맥체인·오늘의 말씀 체크/해제),
     조각말씀·감사일기 작성/수정/삭제, 기도 제목 추가/수정/체크/삭제/순서 변경을 인터넷이 없거나 요청이 실패해도
     사용자별 localStorage(together_mission_pending_<me.key> · Firebase 경로 아님)에 보관했다가
     온라인 복귀 시 자동으로 서버에 반영한다. 큐 항목은 { id, op, path, value|tempKey, seq } 이고
     같은 경로의 연속 변경은 최신 상태 하나만 남기며(seq = 마지막 변경 순서), 서버 성공 응답 후에만 삭제한다.
     글 작성(POST)은 tmpm_<cid> 임시 키로 목록에 즉시 보이고, 그 임시 항목의 수정은 같은 POST 에 병합,
     삭제는 POST 자체를 취소해 서버 POST 0건이 된다. */
  M.MQ_KEY_PREFIX = ('together_mission_' + 'pending_');
  M.MQ_EVERY_MS = 15000;
  M._mqFlushP = null;
  M._mqLastTickAt = 0;
  M.mqKey = function () {
    var me = (C.auth && C.auth.me) ? C.auth.me() : null;
    return me ? M.MQ_KEY_PREFIX + me.key : '';
  };
  M.mqIsOffline = function () {
    try { if (typeof navigator !== 'undefined' && navigator && navigator.onLine === false) return true; } catch (e) {}
    return false;
  };
  /* 오프라인 큐 대상 경로 — 기도(together_mission_prayer)는 1225-102 자체 큐가 담당하므로 제외 */
  M.mqIsEligible = function (sub) {
    var s = String(sub || '');
    if (s.indexOf('together_mission_prayer') === 0) return false;
    if (s === 'together_mission_piece' || s.indexOf('together_mission_piece/') === 0) return true;
    if (s === 'together_mission_thanks' || s.indexOf('together_mission_thanks/') === 0) return true;
    if (s === 'together_mission_mcheyne' || s.indexOf('together_mission_mcheyne/') === 0) return true;
    if (s.indexOf('together_meta/prayer_titles/') === 0) return true;
    return false;
  };
  M.mqQueueGet = function () {
    var k = M.mqKey(); if (!k) return {};
    var q = C.lsGet(k, null);
    return (q && typeof q === 'object' && !Array.isArray(q)) ? q : {};
  };
  M.mqQueueSet = function (q) { var k = M.mqKey(); if (!k) return; C.lsSet(k, q || {}); };
  M.mqPendingCount = function () { return Object.keys(M.mqQueueGet()).length; };
  M.mqNewTempKey = function () {
    var rnd = ''; try { rnd = Math.random().toString(36).slice(2, 8); } catch (e) { rnd = 'x'; }
    return 'tmpm_' + Date.now().toString(36) + rnd;
  };
  function mqSetFrom(obj, segs, val) {
    if (!obj || typeof obj !== 'object' || !segs.length) return;
    var cur = obj;
    for (var i = 0; i < segs.length - 1; i++) {
      if (cur[segs[i]] == null || typeof cur[segs[i]] !== 'object') cur[segs[i]] = {};
      cur = cur[segs[i]];
    }
    if (val === null || val === undefined) delete cur[segs[segs.length - 1]];
    else cur[segs[segs.length - 1]] = C.clone(val);
  }
  function mqDelFrom(obj, segs) {
    if (!obj || typeof obj !== 'object' || !segs.length) return;
    var cur = obj;
    for (var i = 0; i < segs.length - 1; i++) {
      if (cur == null || typeof cur !== 'object') return;
      cur = cur[segs[i]];
    }
    if (cur && typeof cur === 'object') delete cur[segs[segs.length - 1]];
  }
  function mqFieldSegs(k) { return String(k).split('/').filter(Boolean); }
  function mqNextSeq(q) {
    var max = 0;
    for (var id in q) { var s = Number(q[id] && q[id].seq) || 0; if (s > max) max = s; }
    var now = Date.now();
    return now > max ? now : max + 1;
  }
  /* 경로 하나에 대한 대기 항목 — 같은 경로면 마지막 상태 하나만 남긴다. null 값은 삭제(DELETE) */
  function mqPutPathEntry(q, fullPath, value) {
    fullPath = String(fullPath || '').replace(/\/+/g, '/').replace(/^\/+|\/+$/g, '');
    if (!fullPath) return;
    var ts = Date.now(), seq = mqNextSeq(q);
    var isDel = (value === null || value === undefined);
    var prev = q[fullPath];
    if (isDel) {
      for (var k in q) {
        if (k === fullPath) continue;
        var e = q[k]; if (!e || e.op === 'POST') continue;
        if (String(e.path).indexOf(fullPath + '/') === 0) delete q[k];
      }
      q[fullPath] = { id: fullPath, op: 'DELETE', path: fullPath, seq: seq, createdAt: (prev && prev.createdAt) || ts, updatedAt: ts };
      return;
    }
    q[fullPath] = { id: fullPath, op: 'PUT', path: fullPath, value: C.clone(value), seq: seq, createdAt: (prev && prev.createdAt) || ts, updatedAt: ts };
  }
  /* C.db 쓰기 1건을 대기 큐에 반영한다. PATCH 의 평탄 multi-path 본문은 경로별 쓰기로 펼친다. */
  M.mqEnqueueWrite = function (method, sub, val, tempKey) {
    var me = (C.auth && C.auth.me) ? C.auth.me() : null;
    if (!me) return null;
    var path = String(sub || '').replace(/^\/+|\/+$/g, '');
    if (!path) return null;
    var q = M.mqQueueGet();
    var op = (method === 'DEL') ? 'DELETE' : String(method || 'PUT').toUpperCase();
    var ts = Date.now();
    if (op === 'POST') {
      var tk = tempKey || '';
      if (!tk) return null;
      var pkey = 'POST|' + path + '|' + tk;
      var pv = q[pkey];
      q[pkey] = { id: pkey, op: 'POST', path: path, tempKey: tk, value: C.clone(val), seq: mqNextSeq(q), createdAt: (pv && pv.createdAt) || ts, updatedAt: ts };
      M.mqQueueSet(q);
      return pkey;
    }
    /* tmpm_ 임시 키 항목에 대한 수정·삭제 → 같은 대기 POST 항목에 병합하거나 작성 자체를 취소(서버 POST 0건) */
    var tmpHit = null;
    for (var pk in q) {
      var pe = q[pk];
      if (!pe || pe.op !== 'POST' || !pe.tempKey) continue;
      var tbase = pe.path + '/' + pe.tempKey;
      if (path === tbase || path.indexOf(tbase + '/') === 0) { tmpHit = pe; break; }
    }
    if (tmpHit) {
      var rel = path.slice((tmpHit.path + '/' + tmpHit.tempKey).length);
      if (op === 'DELETE' && !rel) {
        delete q[tmpHit.id];
        M.mqQueueSet(q);
        return true;
      }
      var ap = rel.split('/').filter(Boolean);
      if (op === 'DELETE') mqDelFrom(tmpHit.value, ap);
      else if (val && typeof val === 'object' && !Array.isArray(val)) {
        for (var fk in val) {
          if (!Object.prototype.hasOwnProperty.call(val, fk)) continue;
          mqSetFrom(tmpHit.value, ap.concat(mqFieldSegs(fk)), val[fk]);
        }
      } else mqSetFrom(tmpHit.value, ap, val);
      tmpHit.seq = mqNextSeq(q); tmpHit.updatedAt = ts;
      M.mqQueueSet(q);
      return true;
    }
    if (op === 'DELETE') {
      var wasNew = !!(q[path] && q[path].op === 'PUT');
      for (var dk in q) {
        var de = q[dk]; if (!de || de.op === 'POST') continue;
        if (de.path === path || String(de.path).indexOf(path + '/') === 0) delete q[dk];
      }
      /* 기도 제목: 오프라인에서 새로 만든 항목(항목 PUT)을 서버에 올리기 전에 지우면 요청 자체를 취소 — 서버 요청 0건 */
      if (wasNew && path.indexOf('together_meta/prayer_titles/') === 0) { M.mqQueueSet(q); return true; }
      mqPutPathEntry(q, path, null);
      M.mqQueueSet(q);
      return true;
    }
    if (op === 'PATCH' && val && typeof val === 'object' && !Array.isArray(val)) {
      for (var k in val) {
        if (!Object.prototype.hasOwnProperty.call(val, k)) continue;
        mqPutPathEntry(q, path + '/' + String(k), val[k]);
      }
      M.mqQueueSet(q);
      return true;
    }
    mqPutPathEntry(q, path, val);
    M.mqQueueSet(q);
    return true;
  };
  M.mqOfflineNoteText = function (n) { return '📴 오프라인 저장 대기 ' + n + '건 · 연결되면 자동 저장돼요'; };
  /* 대기 중인 항목이 있을 때만 작은 안내 — 탭(renderMine)·미션 시트 상단에 표시 */
  M.mqOfflineNoteHtml = function () {
    var n = M.mqPendingCount();
    return n > 0 ? '<div class="mq-offline-note">' + M.mqOfflineNoteText(n) + '</div>' : '';
  };
  M.mqUpdateOfflineNoteDom = function () {
    try {
      if (typeof document === 'undefined' || !document.querySelectorAll) return;
      var n = M.mqPendingCount();
      if (n > 0) {
        /* 열려 있는 미션 시트에 안내가 아직 없으면 맨 위에 끼워 넣는다 (탭 쪽 안내 유무와 무관) */
        var host = document.getElementById('sheetBody');
        if (host && !host.querySelector('.mq-offline-note')) {
          var d = document.createElement('div');
          d.className = 'mq-offline-note';
          d.textContent = M.mqOfflineNoteText(n);
          host.insertBefore(d, host.firstChild);
        }
      }
      var els = document.querySelectorAll('.mq-offline-note');
      for (var i = 0; i < els.length; i++) {
        var el = els[i];
        if (n > 0) { el.textContent = M.mqOfflineNoteText(n); el.style.display = ''; el.hidden = false; }
        else { el.style.display = 'none'; el.hidden = true; }
      }
    } catch (e) {}
  };
  M.mqAfterEnqueue = function () { try { M.mqUpdateOfflineNoteDom(); } catch (e) {} };
  function mqSortEntries(q) {
    return Object.keys(q).map(function (id) { return q[id]; }).filter(Boolean).sort(function (a, b) {
      return (Number(a.seq) || 0) - (Number(b.seq) || 0) || String(a.id).localeCompare(String(b.id));
    });
  }
  function mqSendEntry(e) {
    return Promise.resolve().then(function () {
      if (!e || !e.path) return { ok: true };
      if (M.mqIsOffline()) return { ok: false };
      if (e.op === 'POST') {
        return C.api(e.path, 'POST', e.value).then(function (res) {
          var newKey = (res && res.name) ? String(res.name) : '';
          return newKey ? { ok: true, newKey: newKey } : { ok: false };
        }, function () { return { ok: false }; });
      }
      var p = (e.op === 'DELETE') ? C.api(e.path, 'DELETE') : C.api(e.path, 'PUT', e.value);
      return p.then(function () { return { ok: true }; }, function () { return { ok: false }; });
    });
  }
  async function mqAfterSent(cur, r) {
    var q = M.mqQueueGet();
    var fresh = q[cur.id];
    if (!fresh) return;
    var newer = (Number(fresh.seq) || 0) > (Number(cur.seq) || 0);
    if (cur.op === 'POST') {
      var base = cur.path, newKey = r.newKey;
      var live = ((C.data[base] || {})[cur.tempKey]) || cur.value;
      var val = C.clone(newer ? live : cur.value);
      try { C.applyLocal(base + '/' + cur.tempKey, 'DELETE', null); } catch (e1) {}
      try { C.applyLocal(base, 'POST', val, newKey); } catch (e2) {}
      try {
        if (M.editingPiece === cur.tempKey) M.editingPiece = newKey;
        if (M.editingThanks === cur.tempKey) M.editingThanks = newKey;
      } catch (e3) {}
      for (var k in q) {
        if (k === cur.id) continue;
        var e = q[k]; if (!e || !e.path) continue;
        if (String(e.path).indexOf(cur.tempKey) >= 0) e.path = String(e.path).split(cur.tempKey).join(newKey);
      }
      if (!newer) delete q[cur.id];
      else {
        delete q[cur.id];
        var nk = 'PUT|' + base + '/' + newKey;
        var prevN = q[nk];
        q[nk] = { id: nk, op: 'PUT', path: base + '/' + newKey, value: val, seq: mqNextSeq(q), createdAt: (prevN && prevN.createdAt) || Date.now(), updatedAt: Date.now() };
      }
      M.mqQueueSet(q);
      try { C._notifyData(base); } catch (e4) {}
      return;
    }
    if (!newer) {
      delete q[cur.id];
      M.mqQueueSet(q);
      try {
        if (cur.op === 'DELETE') C.applyLocal(cur.path, 'DELETE', null);
        else C.applyLocal(cur.path, 'PUT', cur.value);
      } catch (e5) {}
      try { C._notifyData(cur.path); } catch (e6) {}
    }
  }
  /* 대기 큐 전송 — seq 순서대로(서버 성공 후에만 항목 삭제, 실패하면 남은 항목 유지) */
  M.mqFlushQueue = function () {
    if (M._mqFlushP) return M._mqFlushP;
    var me = (C.auth && C.auth.me) ? C.auth.me() : null;
    if (!me) return Promise.resolve(false);
    if (!Object.keys(M.mqQueueGet()).length) return Promise.resolve(true);
    if (M.mqIsOffline()) return Promise.resolve(false);
    var run = (async function () {
      var allOk = true;
      for (var pass = 0; pass < 6; pass++) {
        var list = mqSortEntries(M.mqQueueGet());
        if (!list.length) break;
        var progressed = false;
        for (var i = 0; i < list.length; i++) {
          var cur = M.mqQueueGet()[list[i].id];
          if (!cur) continue;
          var r = false;
          try { r = await mqSendEntry(cur); } catch (er) { r = { ok: false }; }
          if (!r || !r.ok) { allOk = false; break; }
          try { await mqAfterSent(cur, r); } catch (e2) {}
          progressed = true;
        }
        if (!allOk || !progressed) break;
      }
      return allOk;
    })();
    var fin = function (ret) { M._mqFlushP = null; try { M.mqRefreshAfterFlush(); } catch (e) {} return ret; };
    var p = run.then(fin, function () { return fin(false); });
    M._mqFlushP = p;
    return p;
  };
  M.mqQueueTick = function (force) {
    var me = (C.auth && C.auth.me) ? C.auth.me() : null; if (!me) return Promise.resolve(false);
    if (!Object.keys(M.mqQueueGet()).length) return Promise.resolve(true);
    var now = Date.now();
    if (!force && M._mqLastTickAt && now - M._mqLastTickAt < M.MQ_EVERY_MS) return Promise.resolve(false);
    M._mqLastTickAt = now;
    return M.mqFlushQueue();
  };
  M.mqRefreshAfterFlush = function () {
    try { M.mqUpdateOfflineNoteDom(); } catch (e0) {}
    try {
      if (M.sheetKey && !(M.sheetDirty && M.sheetDirty())) M.renderSheetBody();
    } catch (e1) {}
    try {
      if (C.ui && C.ui.tab === 'mission') {
        var root = C.$('app'); if (root) { M.render(root); }
      } else if (C.ui && C.ui.tab === 'home' && C.home && C.home.render) {
        C.home.render(C.$('app'));
      }
    } catch (e2) {}
  };
  /* 서버 GET 재조회(C.db.refresh·M.refreshFromServer)가 아직 전송 안 된 대기 항목을 덮어쓰지 않도록 서버 응답에 합친다 */
  M.mqMergeServerData = function (topPath, srv) {
    var me = (C.auth && C.auth.me) ? C.auth.me() : null;
    if (!me) return srv;
    var q = M.mqQueueGet();
    if (!Object.keys(q).length) return srv;
    var out = (srv && typeof srv === 'object' && !Array.isArray(srv)) ? srv : {};
    var list = mqSortEntries(q);
    for (var i = 0; i < list.length; i++) {
      var e = list[i]; if (!e || !e.path) continue;
      if (e.op === 'POST') {
        if (e.path === topPath && e.tempKey) out[e.tempKey] = C.clone(e.value);
        continue;
      }
      var rel = null;
      if (e.path === topPath) rel = [];
      else if (e.path.indexOf(topPath + '/') === 0) rel = e.path.slice(topPath.length + 1).split('/').filter(Boolean);
      if (rel === null) continue;
      if (!rel.length) continue;
      if (e.op === 'DELETE') mqDelFrom(out, rel);
      else mqSetFrom(out, rel, e.value);
    }
    return out;
  };

  /* DB 쓰기 뒤: 같은 프레임에 한 번만 렌더 (이미 같은 데이터로 그렸으면 생략) */
  function afterWrite() {
    if (C.flushRender) C.flushRender();
    if (C._renderedVersion !== C.dataVersion) M.refreshViews();
  }
  M.afterWrite = afterWrite;
  /* 화면 동기화: 현재 탭 요약 + 열린 미션 시트를 한 번에 다시 그린다 */
  M.refreshViews = function () {
    var root = C.$('app');
    if (root) {
      if (C.ui.tab === 'mission') M.render(root);
      else if (C.ui.tab === 'home' && C.home && C.home.render) C.home.render(root);
    }
    if (M.sheetKey) M.renderSheetBody();
    C._renderedVersion = C.dataVersion;
  };
  /* ---------------- 1225-95: 미션 데이터 서버 최신화 (옛 캐시 고착 방지) ----------------
     부팅 때 한 번 읽은 localStorage 캐시(12/23 스냅샷 등)가 그대로 남지 않도록
     미션 탭 진입 · 미션 시트 열기 · 주간 현황 시트 열기 · (auth) 포그라운드 복귀 때
     together_mission_* 경로를 서버에서 다시 읽는다. GET만 하고 쓰기는 0건,
     네트워크 실패·빈 응답이면 기존 데이터를 유지한다. */
  M.REFRESH_MIN_GAP = 1200;
  M.MISSION_PATHS = ['together_mission_config', 'together_mission_piece', 'together_mission_mcheyne', 'together_mission_thanks', 'together_mission_prayer'];
  M.PATH_BY_SHEET = {
    piece: ['together_mission_piece', 'together_mission_config'],
    thanks: ['together_mission_thanks', 'together_mission_config'],
    prayer: ['together_mission_prayer', 'together_mission_config', 'together_meta'],
    mcheyne: ['together_mission_mcheyne', 'together_mission_config'],
    weekly: ['together_mission_config', 'together_mission_piece', 'together_mission_mcheyne', 'together_mission_thanks', 'together_mission_prayer']
  };
  M.refreshFromServer = function (kind, minGap, force) {
    if (!C.db || !C.db.refresh) return Promise.resolve(null);
    var known = !!(kind && M.PATH_BY_SHEET[kind]);
    var paths = known ? M.PATH_BY_SHEET[kind] : M.MISSION_PATHS;
    var key = 'mission:' + (known ? kind : 'all');
    return C.db.refresh(key, paths, { minGap: minGap != null ? minGap : M.REFRESH_MIN_GAP, force: !!force }).then(function (r) {
      /* 1225-108: 서버 최신값을 받은 뒤 어제 체크한 기도 제목 자동 전체해제 */
      try { M.resetStalePrayerTitles(); } catch (ePt) {}
      return r;
    });
  };
  /* 서버 재동기화로 데이터가 바뀌었을 때: 미션 탭·열린 시트를 조용히 다시 그린다 */
  M.onServerUpdate = function (paths) {
    var dirty = false;
    try { dirty = !!(M.sheetDirty && M.sheetDirty()); } catch (e) {}
    /* 1225-108: 서버 최신값에 어제 체크된 기도 제목이 있으면 먼저 자동 전체해제 */
    try { M.resetStalePrayerTitles(); } catch (ePtU) {}
    if (C.ui && C.ui.tab === 'mission') {
      var root = C.$('app');
      if (root) M.render(root);
      if (M.sheetKey && !dirty) M.renderSheetBody();
      C._renderedVersion = C.dataVersion;
      return;
    }
    if (M.sheetKey && !dirty) M.renderSheetBody();
  };
  /* — 조각말씀 / 감사일기 저장·수정·삭제 ---------------- */
  M.canEditEntry = function (e) {
    var me = C.auth.me(); if (!me || !e) return false;
    if (M.isEntryLocked(e)) return false;   /* 1225-96: 지난 주 글은 본인·오너도 수정·삭제 불가 */
    return e.userKey === me.key || C.auth.isOwner();
  };
  /* 조각말씀 같은 링크 판정: 유튜브 형태 차이·추적 파라미터·끝 슬래시는 같은 링크로 본다 */
  M.pieceLinkKey = function (u) {
    var s = String(u || '').trim(); if (!s) return '';
    var yt = M.youtubeWatchUrl ? M.youtubeWatchUrl(s) : '';
    if (yt) return yt;
    try {
      var url = new URL(M.normUrl(s));
      var host = String(url.hostname || '').toLowerCase().replace(/^www\./, '');
      var path = String(url.pathname || '/').replace(/\/+$/, '') || '/';
      var params = [];
      if (url.searchParams) {
        url.searchParams.forEach(function (v, k) {
          if (/^(utm_|fbclid$|gclid$|si$|feature$)/i.test(k)) return;
          params.push(k + '=' + v);
        });
      }
      params.sort();
      return url.protocol + '//' + host + (url.port ? ':' + url.port : '') + path + (params.length ? '?' + params.join('&') : '') + (url.hash || '');
    } catch (e) { return M.normUrl(s).replace(/\/+$/, ''); }
  };
  /* 기존 글들 중 같은 링크가 몇 건인지, 본인이 이미 올린 적이 있는지 */
  M.pieceDupInfoFor = function (link, userKey, excludeId) {
    var key = M.pieceLinkKey(link);
    var info = { count: 0, ordinal: 1, sameUser: false };
    if (!key) return info;
    var col = C.data.together_mission_piece || {};
    for (var id in col) {
      if (excludeId && id === excludeId) continue;
      var e = col[id]; if (!e || !e.link) continue;
      if (M.pieceLinkKey(e.link) !== key) continue;
      info.count++;
      if (userKey && e.userKey === userKey) info.sameUser = true;
    }
    info.ordinal = info.count + 1;
    return info;
  };
  /* 글별 같은 링크 순번(오래된 글부터 1·2·3…)과 본인 중복 여부 */
  M.pieceDupMap = function () {
    var col = C.data.together_mission_piece || {}, list = [];
    for (var id in col) { var e = col[id]; if (e && e.link) list.push(Object.assign({ id: id }, e)); }
    list.sort(function (a, b) {
      return String(a.date || '').localeCompare(String(b.date || '')) ||
        (a.createdAt || 0) - (b.createdAt || 0) || String(a.id).localeCompare(String(b.id));
    });
    var seen = {}, map = {};
    list.forEach(function (p) {
      var key = M.pieceLinkKey(p.link); if (!key) return;
      var g = seen[key] || (seen[key] = { n: 0, users: {} });
      g.n++;
      map[p.id] = { n: g.n, sameUser: !!g.users[p.userKey] };
      g.users[p.userKey] = 1;
    });
    return map;
  };
  M.pieceDupBadge = function (info) {
    if (!info || info.n < 2) return '';
    var label = (info.sameUser ? '중복 · ' : '') + '같은 링크 ' + info.n + '번째';
    return ' <span class="dup-badge">' + label + '</span>';
  };
  M.savePiece = async function () {
    try {
      var me = C.auth.me(); if (!me) return;
      var text = C.val('pieceText'), link = C.val('pieceLink');
      if (!text) throw new Error('묵상글을 입력하세요.');
      var dup = link ? M.pieceDupInfoFor(link, me.key, M.editingPiece) : null;
      var oldP0 = M.editingPiece ? (C.data.together_mission_piece || {})[M.editingPiece] : null;
      if (oldP0 && M.isEntryLocked(oldP0)) throw new Error(M.WEEK_LOCK_MSG);   /* 1225-96: 지난 주 글 수정 차단 */
      if (M.editingPiece && !M.canEditEntry(oldP0)) throw new Error('본인 글 또는 오너만 수정할 수 있습니다.');
      var sameAsOld = !!(oldP0 && link && M.pieceLinkKey(oldP0.link) === M.pieceLinkKey(link));
      /* 본인이 이미 올린 링크면 등록 전에 알려 주고, 그래도 올릴지 확인한다 */
      if (dup && dup.sameUser && !sameAsOld) {
        C.confirmBox('중복이에요. 이미 올린 링크와 같아요. 이번이 같은 링크 ' + dup.ordinal + '번째예요. 그래도 등록할까요?', function () { M._doSavePiece(dup); });
        return;
      }
      /* 1225-97: 묵상글 수정 저장은 인앱 확인 팝업(취소/수정) 1회 뒤에만 반영 */
      if (M.editingPiece) {
        C.confirmBox('이 묵상글을 수정 저장할까요?', function () { M._doSavePiece(dup); }, { title: '묵상글 수정', ok: '수정' });
        return;
      }
      await M._doSavePiece(dup);
    } catch (e) { if (!e.code) C.toast(e.message || '오류', 'error'); }
  };
  M._doSavePiece = async function (dup) {
    try {
      var me = C.auth.me(); if (!me) return;
      var text = C.val('pieceText'), link = C.val('pieceLink'), linkTitle = C.val('pieceLinkTitle');
      if (!text) throw new Error('묵상글을 입력하세요.');
      if (link && !linkTitle) { try { linkTitle = await M.fetchLinkTitle(link); } catch (e) { linkTitle = ''; } }
      linkTitle = String(linkTitle || '').trim().slice(0, 120);
      if (M.editingPiece) {
        var oldP = (C.data.together_mission_piece || {})[M.editingPiece];
        if (oldP && M.isEntryLocked(oldP)) throw new Error(M.WEEK_LOCK_MSG);   /* 1225-96: 지난 주 글 수정 차단(직접 호출 포함) */
        if (!M.canEditEntry(oldP)) throw new Error('본인 글 또는 오너만 수정할 수 있습니다.');
        await C.db.patch('together_mission_piece/' + M.editingPiece, { text: text, link: link, linkTitle: linkTitle, updatedAt: Date.now() });
        M.editingPiece = null; C.toast('묵상이 수정되었습니다.', 'success');
      } else {
        var alreadyDayP = M.hasRecordOn('piece', me.key, C.today());
        await C.db.post('together_mission_piece', { userKey: me.key, date: C.today(), link: link, linkTitle: linkTitle, text: text, createdAt: Date.now() });
        C.toast(dup && dup.count > 0
          ? '묵상이 등록되었습니다 — ' + (dup.sameUser ? '중복 · ' : '') + '같은 링크 ' + dup.ordinal + '번째예요 ✓' + (alreadyDayP ? ' (추가 작성 · 인정 1회)' : '')
          : '묵상이 등록되었습니다 — ' + (alreadyDayP ? '오늘은 이미 인정됐어요 · 추가 작성(인정 1회)' : '오늘의 조각말씀 성공 ✓'), 'success');
      }
      afterWrite();
    } catch (e) { if (!e.code) C.toast(e.message || '오류', 'error'); }
  };
  M.editPiece = function (id) {
    var e = (C.data.together_mission_piece || {})[id]; if (!e) return;
    if (M.isEntryLocked(e)) { C.toast(M.WEEK_LOCK_MSG, 'info'); return; }
    if (!M.canEditEntry(e)) { C.toast('본인 글 또는 오너만 수정할 수 있습니다.', 'info'); return; }
    M.editingPiece = id; M.renderSheetBody();
    var t = C.$('pieceText'); if (t) { t.focus(); try { t.scrollIntoView({ block: 'center' }); } catch (err) {} }
  };
  M.cancelEditPiece = function () { M.editingPiece = null; M.renderSheetBody(); };
  M.deletePiece = function (id) {
    var e0 = (C.data.together_mission_piece || {})[id];
    if (!e0) return;
    if (M.isEntryLocked(e0)) { C.toast(M.WEEK_LOCK_MSG, 'info'); return; }
    if (!M.canEditEntry(e0)) { C.toast('본인 글 또는 오너만 삭제할 수 있습니다.', 'info'); return; }
    C.confirmBox('이 묵상 기록을 삭제할까요?', async function () {
      try { await C.db.del('together_mission_piece/' + id); if (M.editingPiece === id) M.editingPiece = null; C.toast('삭제되었습니다.'); M.refreshViews(); } catch (e) {}
    }, { title: '묵상 기록 삭제', ok: '삭제' });
  };
  M.saveThanks = async function () {
    try {
      var me = C.auth.me(); if (!me) return;
      var title = C.val('thanksTitle'), text = C.val('thanksText');
      if (!title && !text) throw new Error('감사 제목이나 내용을 하나 이상 입력하세요.');
      if (M.editingThanks) {
        var oldT = (C.data.together_mission_thanks || {})[M.editingThanks];
        if (oldT && M.isEntryLocked(oldT)) throw new Error(M.WEEK_LOCK_MSG);   /* 1225-96: 지난 주 글 수정 차단 */
        if (!M.canEditEntry(oldT)) throw new Error('본인 글 또는 오너만 수정할 수 있습니다.');
        /* 1225-97: 감사일기 수정 저장은 인앱 확인 팝업(취소/수정) 1회 뒤에만 반영 */
        C.confirmBox('이 감사일기를 수정 저장할까요?', function () { M._doSaveThanksEdit(title, text); }, { title: '감사일기 수정', ok: '수정' });
        return;
      }
      var alreadyDayT = M.hasRecordOn('thanks', me.key, C.today());
      await C.db.post('together_mission_thanks', { userKey: me.key, date: C.today(), title: title, text: text, createdAt: Date.now() });
      C.toast('감사일기가 등록되었습니다 — ' + (alreadyDayT ? '오늘은 이미 인정됐어요 · 추가 작성(인정 1회)' : '오늘의 감사일기 성공 ✓'), 'success');
      afterWrite();
    } catch (e) { if (!e.code) C.toast(e.message || '오류', 'error'); }
  };
  M._doSaveThanksEdit = async function (title, text) {
    try {
      var oldT = (C.data.together_mission_thanks || {})[M.editingThanks];
      if (oldT && M.isEntryLocked(oldT)) throw new Error(M.WEEK_LOCK_MSG);
      if (!M.canEditEntry(oldT)) throw new Error('본인 글 또는 오너만 수정할 수 있습니다.');
      await C.db.patch('together_mission_thanks/' + M.editingThanks, { title: title, text: text, updatedAt: Date.now() });
      M.editingThanks = null; C.toast('감사일기가 수정되었습니다.', 'success');
      afterWrite();
    } catch (e) { if (!e.code) C.toast(e.message || '오류', 'error'); }
  };
  M.editThanks = function (id) {
    var e = (C.data.together_mission_thanks || {})[id]; if (!e) return;
    if (M.isEntryLocked(e)) { C.toast(M.WEEK_LOCK_MSG, 'info'); return; }
    if (!M.canEditEntry(e)) { C.toast('본인 글 또는 오너만 수정할 수 있습니다.', 'info'); return; }
    M.editingThanks = id; M.renderSheetBody();
    var t = C.$('thanksTitle'); if (t) { t.focus(); try { t.scrollIntoView({ block: 'center' }); } catch (err) {} }
  };
  M.cancelEditThanks = function () { M.editingThanks = null; M.renderSheetBody(); };
  M.deleteThanks = function (id) {
    var e0 = (C.data.together_mission_thanks || {})[id];
    if (!e0) return;
    if (M.isEntryLocked(e0)) { C.toast(M.WEEK_LOCK_MSG, 'info'); return; }
    if (!M.canEditEntry(e0)) { C.toast('본인 글 또는 오너만 삭제할 수 있습니다.', 'info'); return; }
    C.confirmBox('이 감사일기를 삭제할까요?', async function () {
      try { await C.db.del('together_mission_thanks/' + id); if (M.editingThanks === id) M.editingThanks = null; C.toast('삭제되었습니다.'); M.refreshViews(); } catch (e) {}
    }, { title: '감사일기 삭제', ok: '삭제' });
  };
  M.openLink = function (url) {
    url = String(url || '').trim(); if (!url) { C.toast('먼저 링크(URL)를 입력하세요.', 'info'); return; }
    if (!/^https?:\/\//i.test(url)) url = 'https://' + url;
    try { window.open(url, '_blank', 'noopener'); } catch (e) {}
  };

  /* ---------------- 조각말씀 링크 제목 자동 가져오기 (CORS 우회 순차 시도 · 실패해도 저장을 막지 않음) ---------------- */
  M._titleCache = {};
  M.normUrl = function (u) {
    u = String(u || '').trim(); if (!u) return '';
    if (!/^https?:\/\//i.test(u)) u = 'https://' + u;
    return u;
  };
  M.hostOf = function (u) {
    try { return new URL(M.normUrl(u)).hostname.replace(/^www\./, ''); } catch (e) { return ''; }
  };
  M.linkLabel = function (u, title) {
    var t = String(title || '').trim(); if (t) return t;
    return M.hostOf(u) || String(u || '');
  };
  function fetchJsonTimed(url, ms) {
    return new Promise(function (resolve) {
      var done = false, ctrl = null, timer = null;
      function fin(v) { if (done) return; done = true; if (timer) clearTimeout(timer); if (ctrl) { try { ctrl.abort(); } catch (e) {} } resolve(v); }
      try {
        var opt = {};
        if (window.AbortController) { ctrl = new AbortController(); opt.signal = ctrl.signal; }
        timer = setTimeout(function () { fin(null); }, ms || 3500);
        window.fetch(url, opt).then(function (r) {
          if (!r || !r.ok) { fin(null); return; }
          try { r.json().then(function (j) { fin(j); }, function () { fin(null); }); } catch (e) { fin(null); }
        }, function () { fin(null); });
      } catch (e) { fin(null); }
    });
  }
  /* YouTube 영상 URL을 표준 watch URL로 정규화: /live/<id>·/shorts/<id>·/embed/<id>·youtu.be/<id>·watch?v=<id> → https://www.youtube.com/watch?v=<id> (?si= 등 제거) */
  M.youtubeWatchUrl = function (u) {
    var s = String(u || '').trim(); if (!s) return '';
    if (!/^https?:\/\//i.test(s)) s = 'https://' + s;
    try {
      var url = new URL(s);
      var host = String(url.hostname || '').toLowerCase().replace(/^www\./, '').replace(/^m\./, '');
      var m;
      if (host === 'youtu.be') {
        m = /^\/([A-Za-z0-9_-]{6,})/.exec(url.pathname);
        return m ? 'https://www.youtube.com/watch?v=' + m[1] : '';
      }
      if (host === 'youtube.com' || host === 'music.youtube.com' || host === 'youtube-nocookie.com') {
        if (url.pathname === '/watch' || url.pathname === '/watch/') {
          var v = url.searchParams ? url.searchParams.get('v') : '';
          return v ? 'https://www.youtube.com/watch?v=' + v : '';
        }
        m = /^\/(?:live|shorts|embed)\/([A-Za-z0-9_-]{6,})/.exec(url.pathname);
        if (m) return 'https://www.youtube.com/watch?v=' + m[1];
      }
    } catch (e) {}
    return '';
  };
  M.fetchLinkTitle = function (url) {
    var u = M.normUrl(url);
    if (!u || !/^https?:\/\//i.test(u)) return Promise.resolve('');
    var yt = M.youtubeWatchUrl(u);
    var q = yt || u; // YouTube는 표준 watch URL로 정규화해서 조회
    if (M._titleCache[q]) return Promise.resolve(M._titleCache[q]);
    return new Promise(function (resolve) {
      var settled = false, hardTimer = null;
      function finish(t) {
        if (settled) return; settled = true;
        if (hardTimer) clearTimeout(hardTimer);
        t = String(t == null ? '' : t).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
        if (t) { M._titleCache[q] = t; M._titleCache[u] = t; }
        resolve(t);
      }
      hardTimer = setTimeout(function () { finish(''); }, 9000);
      var tryHtml = function () {
        fetchJsonTimed('https://api.allorigins.win/get?url=' + encodeURIComponent(q), 4000).then(function (j) {
          var html = j && (j.contents || j.contents_string); if (!html) return finish('');
          var h = String(html), t = '';
          var m = /<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i.exec(h) || /<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:title["']/i.exec(h);
          if (m) t = m[1];
          if (!t) { var mt = /<title[^>]*>([^<]*)<\/title>/i.exec(h); if (mt) t = mt[1]; }
          try { t = t.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>'); } catch (e) {}
          finish(t);
        });
      };
      /* 1순위 noembed (CORS * 지원 · 정규화 URL) → 실패 시 allorigins HTML 폴백 (3~4초 타임아웃) */
      fetchJsonTimed('https://noembed.com/embed?url=' + encodeURIComponent(q), 3500).then(function (j) {
        if (j && j.title && !j.error) return finish(j.title);
        tryHtml();
      });
    });
  };
  M.TITLE_PH = '🔗 링크 제목 (링크를 넣으면 자동으로 불러와요)';
  M.TITLE_PH_FAIL = '자동 조회 안 됨 · 직접 입력 가능';
  M._titleTimer = 0; M._titleReq = 0; M._titleAuto = ''; M._titleManual = false;
  M.onPieceLinkInput = function () {
    try {
      var inp = C.$('pieceLink'); if (!inp) return;
      var u = M.normUrl(inp.value);
      var prev = C.$('pieceLinkPreview');
      if (!u || !/^https?:\/\//i.test(u)) { if (prev) prev.textContent = ''; return; }
      if (M._titleTimer) clearTimeout(M._titleTimer);
      M._titleTimer = setTimeout(function () { M.runPieceTitleFetch(u); }, 450);
    } catch (e) {}
  };
  M.runPieceTitleFetch = function (url) {
    var u = url ? M.normUrl(url) : '';
    if (!u) { var inp0 = C.$('pieceLink'); u = M.normUrl(inp0 && inp0.value); }
    if (!u) return Promise.resolve('');
    var prev = C.$('pieceLinkPreview'), ti = C.$('pieceLinkTitle');
    var hit = M._titleCache[u] || (M.youtubeWatchUrl(u) ? M._titleCache[M.youtubeWatchUrl(u)] : '');
    if (hit) {
      if (prev) prev.textContent = '🔗 ' + hit;
      if (ti && !ti.value.trim()) { ti.value = hit; M._titleAuto = hit; }
      if (ti) ti.placeholder = M.TITLE_PH;
      return Promise.resolve(hit);
    }
    if (prev) prev.textContent = '⏳ 제목 불러오는 중…';
    if (ti) ti.placeholder = M.TITLE_PH;
    var req = ++M._titleReq;
    return M.fetchLinkTitle(u).then(function (title) {
      if (req !== M._titleReq) return title;
      if (title) {
        if (ti && (!ti.value.trim() || ti.value.trim() === M._titleAuto)) { ti.value = title; M._titleAuto = title; }
        if (ti) ti.placeholder = M.TITLE_PH;
        if (prev) prev.textContent = '🔗 ' + title;
      } else {
        if (ti && !ti.value.trim()) ti.placeholder = M.TITLE_PH_FAIL;
        if (prev) prev.textContent = '🔗 ' + (M.hostOf(u) || '링크');
      }
      return title;
    });
  };

  /* ---------------- 진행률 · 전체 참가자 현황 · 전체 모아보기 ---------------- */
  M.ALL_STEP = 5;
  M.allPieceShown = 5;
  M.allThanksShown = 5; /* 1225-100: 감사일기는 더보기 없이 전체를 계속 나열(값은 호환용으로만 유지) */
  M.morePiece = function () { M.allPieceShown = (M.allPieceShown || M.ALL_STEP) + M.ALL_STEP; M.refreshAllList('piece'); };
  M.moreThanks = function () { M.refreshAllList('thanks'); };

  function mstatHtml(k, st) {
    var d = M.defOf(k) || { name: k, icon: '' };
    var label = st === 'done' ? 'O' : (st === 'doing' ? '진행중' : 'X');
    return '<span class="mstat ' + st + '" data-k="' + k + '" title="' + C.esc(d.name) + '">' + d.icon + ' ' + C.esc(M.TINY[k] || d.name) + ' <b>' + label + '</b></span>';
  }

  /* 미션 선택 → 내 미션 탭의 해당 미션 팝업 시트 열기 (홈·진행률에서 공통 사용) */
  M.goCard = function (k) {
    if (C.ui) C.ui.mView = 'mine';
    if (k === 'mcheyne') { M.mcDate = C.today(); M.mcMonth = M.mcDate.slice(0, 7); }
    M.render(C.$('app'));
    M.openMission(k);
  };

  /* 진행률 카드: 그룹별 진행률 바 + 완료 수/전체 수만 (아래 4개 미션 카드와 중복되는 칩은 뺐다) */
  M.renderProgress = function (me) {
    var cfg = M.cfg(), today = C.today();
    var cy = M.cycleStatus(me.key);
    var dailyDefs = M.DEFS.filter(function (d) { return cfg[d.k].freq !== 'weekly'; });
    var weeklyDefs = M.DEFS.filter(function (d) { return cfg[d.k].freq === 'weekly'; });
    var group = function (id, title, defs, doneN, totalN, note) {
      if (!defs.length) {
        return '<div class="prog-group empty" id="' + id + '">' +
          '<div class="prog-group-head"><b>' + title + '</b><span class="muted small">없음</span></div>' +
          '<div class="foot-note">설정된 ' + title + '이 없습니다.</div></div>';
      }
      var pct = totalN ? Math.round(doneN / totalN * 100) : 0;
      return '<div class="prog-group" id="' + id + '">' +
        '<div class="prog-group-head"><b>' + title + '</b>' + (note ? '<span class="muted small">' + note + '</span>' : '') +
        '<span class="prog-count">' + doneN + '/' + totalN + '</span></div>' +
        '<div class="bar"><div class="bar-fill" style="width:' + pct + '%"></div></div></div>';
    };
    return '<div class="card progress-card" id="missionProgress">' +
      '<div class="mine-sum-head"><span>🎯 미션 진행률 <b id="myProgressCount">' + cy.done + '/' + cy.total + '</b></span>' +
      '<span class="muted small">' + C.fmtDay(today, true) + '</span></div>' +
      group('todayProgressGroup', '오늘 미션', dailyDefs, cy.dailyDone, cy.dailyTotal, '매일') +
      group('weekProgressGroup', '이번 주 미션', weeklyDefs, cy.weeklyCount, cy.weeklyGoal, '월~일 ' + C.fmtShort(C.weekStart(today)) + ' ~ ' + C.fmtShort(C.weekEnd(today))) +
      '<div class="foot-note">기준일 ' + cfg.startDate + ' · 매일 미션은 오늘, 주 N회 미션은 이번 주 월~일 목표 횟수 기준(완료 일수/목표) · 하루 여러 번 기록해도 인정은 1일 1회 · 미션 카드를 누르면 팝업으로 열립니다</div>' +
      '</div>';
  };

  M.allEntries = function (kind) {
    var col = kind === 'piece' ? C.data.together_mission_piece : C.data.together_mission_thanks;
    var list = [];
    for (var id in col) { var e = col[id]; if (!e) continue; list.push(Object.assign({ id: id }, e)); }
    list.sort(function (a, b) { return (b.date || '').localeCompare(a.date || '') || (b.createdAt || 0) - (a.createdAt || 0); });
    return list;
  };
  /* 모아보기 필터 (작성자·단어 검색) — 리스트 영역만 부분 갱신해 한글 입력(IME)이 끊기지 않게 한다 */
  M.allFilter = { piece: { q: '', who: '' }, thanks: { q: '', who: '' } };
  M.authorOptions = function (kind) {
    var list = M.allEntries(kind), seen = {}, out = [], nameCount = {};
    list.forEach(function (p) {
      var k = p.userKey || '', nm = M.userName(k);
      if (seen[k]) return; seen[k] = 1;
      nameCount[nm] = (nameCount[nm] || 0) + 1;
      var u = (C.data.together_users || {})[k] || {};
      out.push({ key: k, name: nm, id: u.id || '' });
    });
    out.forEach(function (o) { o.label = (nameCount[o.name] > 1 && o.id) ? o.name + ' (' + o.id + ')' : o.name; });
    out.sort(function (a, b) { return a.name.localeCompare(b.name, 'ko'); });
    return out;
  };
  M.filteredAllEntries = function (kind) {
    var f = M.allFilter[kind] || { q: '', who: '' };
    var q = String(f.q || '').trim().toLowerCase();
    return M.allEntries(kind).filter(function (p) {
      if (f.who && String(p.userKey || '') !== f.who) return false;
      if (q) {
        var hay = [p.text || '', p.title || '', p.linkTitle || '', p.link || '', M.userName(p.userKey) || ''].join(' ').toLowerCase();
        if (hay.indexOf(q) < 0) return false;
      }
      return true;
    });
  };
  /* 조각말씀·감사일기 올린 순서 번호: 가장 먼저 올린 글이 1번 (목록 표시 순서·필터와 무관) */
  M.entryOrderMap = function (kind) {
    var list = M.allEntries(kind).slice().sort(function (a, b) {
      return String(a.date || '').localeCompare(String(b.date || '')) ||
        (a.createdAt || 0) - (b.createdAt || 0) || String(a.id).localeCompare(String(b.id));
    });
    var map = {};
    list.forEach(function (p, i) { map[p.id] = i + 1; });
    return map;
  };
  M.entryNoBadge = function (n) {
    return n ? '<span class="entry-no">' + n + '번</span> ' : '';
  };
  /* 1225-56: 같은 사람·같은 날짜 기록 중 가장 먼저 올린 글만 미션 인정 — 추가 작성(중복 날짜) 여부 맵 */
  M.dupDayMap = function (kind) {
    var list = M.allEntries(kind).slice().sort(function (a, b) {
      return String(a.date || '').localeCompare(String(b.date || '')) ||
        (a.createdAt || 0) - (b.createdAt || 0) || String(a.id).localeCompare(String(b.id));
    });
    var seen = {}, map = {};
    list.forEach(function (e) {
      var k = String(e.userKey || '') + '|' + String(e.date || '');
      map[e.id] = !!seen[k];
      seen[k] = 1;
    });
    return map;
  };
  M.dupDayBadge = function (dup, date, today) {
    if (!dup) return '';
    return ' <span class="dup-badge dup-day-badge">' + (today && date === today ? '오늘 이미 인정됨 (추가 작성)' : '이 날 이미 인정됨 (추가 작성)') + '</span>';
  };
  /* 1225-100: 감사일기 기록은 접지 않고 모두 계속 나열 — 주(월~일)별로 차분하게 소제목만 구분 */
  M.thanksWeekGroupsHtml = function (list, entryHtml) {
    var today = C.today();
    var wkStart = C.isYmd(today) ? C.weekStart(today) : '';
    var prevWk = wkStart ? C.addDays(wkStart, -7) : '';
    var todayYear = wkStart ? wkStart.slice(0, 4) : '';
    var groups = [], gmap = {};
    list.forEach(function (p) {
      var wk = C.isYmd(p.date) ? C.weekStart(p.date) : '';
      var g = gmap[wk];
      if (!g) { g = gmap[wk] = { wk: wk, rows: [] }; groups.push(g); }
      g.rows.push(p);
    });
    groups.sort(function (a, b) { return String(b.wk || '').localeCompare(String(a.wk || '')); });
    var md = function (ymd) { return String(ymd || '').slice(5, 7) + '/' + String(ymd || '').slice(8, 10); };
    return groups.map(function (g) {
      var ws = g.wk, we = ws ? C.addDays(ws, 6) : '';
      var isNow = !!ws && ws === wkStart;
      var isPrev = !!ws && ws === prevWk;
      var yrPrefix = (ws && !isNow && !isPrev && String(ws).slice(0, 4) !== todayYear) ? String(ws).slice(0, 4) + '. ' : '';
      var range = ws ? md(ws) + ' ~ ' + md(we) : '날짜 미상';
      var badge = isNow ? '<span class="th-week-now">이번 주</span> ' : (isPrev ? '<span class="th-week-tag">지난 주</span> ' : '');
      return '<div class="th-week' + (isNow ? ' th-week-current' : '') + '" data-week="' + C.esc(ws) + '">' +
        '<div class="th-week-head"><span class="th-week-label">' + badge + C.esc(yrPrefix + range) + '</span>' +
        '<span class="th-week-count">' + g.rows.length + '건</span></div>' +
        '<div class="th-week-body">' + g.rows.map(entryHtml).join('') + '</div>' +
      '</div>';
    }).join('');
  };
  M.allListItemsHtml = function (kind) {
    var isPiece = kind === 'piece';
    var list = M.filteredAllEntries(kind);
    var f = M.allFilter[kind] || { q: '', who: '' };
    var shown = isPiece ? (M.allPieceShown || M.ALL_STEP) : list.length;
    var listId = isPiece ? 'allPieceList' : 'allThanksList';
    var btnId = 'morePieceBtn';
    var moreFn = 'morePiece';
    var editFn = isPiece ? 'editPiece' : 'editThanks';
    var delFn = isPiece ? 'deletePiece' : 'deleteThanks';
    if (!list.length) {
      var filtering = !!(String(f.q || '').trim() || f.who);
      return '<div class="entry-list all-entries" id="' + listId + '">' +
        (filtering ? '<div class="empty">조건에 맞는 글이 없습니다.<br><button type="button" class="btn ghost small all-filter-reset" id="allReset' + (isPiece ? 'Piece' : 'Thanks') + '" onclick="TG.missions.resetAllFilter(\'' + kind + '\')">필터 초기화</button></div>'
          : '<div class="empty">' + (isPiece ? '아직 등록된 묵상이 없습니다.' : '아직 감사일기가 없습니다.') + '</div>') + '</div>';
    }
    var dupMap = isPiece ? M.pieceDupMap() : {};
    var orderMap = M.entryOrderMap(kind);
    var dayDupMap = M.dupDayMap(kind), todayYmd = C.today();
    var entryHtml = function (p) {
      var can = M.canEditEntry(p);
      /* 1225-96: 지난 주 글은 수정·삭제 버튼을 두지 않고 잠금 표시만 — 읽기는 그대로 */
      var acts = can ? '<span class="entry-acts"><button type="button" class="mini-btn" onclick="TG.missions.' + editFn + '(\'' + p.id + '\')">✏️ 수정</button><button type="button" class="mini-btn danger" onclick="TG.missions.' + delFn + '(\'' + p.id + '\')">🗑</button></span>'
        : (M.isEntryLocked(p) ? '<span class="entry-acts"><span class="entry-lock-tag" title="지난주에 쓴 글은 수정·삭제할 수 없어요" aria-label="지난주 글 · 수정 잠김">🔒 지난주 글</span></span>' : '');
      /* 조각말씀: 메타 줄 → 링크(맨 위, 눈에 띄게) → 묵상 내용(아래, 큰 글씨) */
      var linkHtml = (isPiece && p.link) ? '<div class="entry-link-row"><button type="button" class="linklike entry-link piece-link" data-url="' + C.esc(p.link) + '" onclick="TG.missions.openLink(\'' + C.esc(p.link).replace(/'/g, '&#39;') + '\')">🔗 ' + C.esc(M.linkLabel(p.link, p.linkTitle)) + '</button>' + M.pieceDupBadge(dupMap[p.id]) + '</div>' : '';
      return '<div class="entry' + (isPiece ? ' entry-piece' : '') + '" data-id="' + C.esc(p.id) + '">' +
        '<div class="entry-head"><span class="entry-who">' + M.entryNoBadge(orderMap[p.id]) + '<b>' + C.esc(M.userName(p.userKey)) + '</b> <span class="entry-date">' + C.fmtShort(p.date) + '</span>' + (M.entryLate(kind, p) ? ' <span class="late-badge">지각</span>' : '') + M.dupDayBadge(dayDupMap[p.id], p.date, todayYmd) + '</span>' + acts + '</div>' +
        (!isPiece && p.title ? '<div class="entry-title">' + C.esc(p.title) + '</div>' : '') +
        linkHtml +
        '<div class="' + (isPiece ? 'entry-body piece-body' : 'entry-body') + '">' + C.esc(p.text || '') + '</div>' +
        '</div>';
    };
    if (!isPiece) {
      /* 1225-100: 더 보기 버튼 없이 필터 결과의 모든 감사일기를 이번 주 → 지난 주 → 이전 주 순으로 계속 표시 */
      return '<div class="entry-list all-entries thanks-weeks" id="allThanksList">' + M.thanksWeekGroupsHtml(list, entryHtml) + '</div>';
    }
    var html = '<div class="entry-list all-entries" id="' + listId + '">' + list.slice(0, shown).map(entryHtml).join('') + '</div>';
    if (list.length > shown) html += '<div class="btn-row"><button type="button" class="btn ghost small" id="' + btnId + '" onclick="TG.missions.' + moreFn + '()">더 보기 (' + (list.length - shown) + '건 남음)</button></div>';
    return html;
  };
  M.allListHtml = function (kind) {
    var isPiece = kind === 'piece';
    var cap = isPiece ? 'Piece' : 'Thanks';
    var f = M.allFilter[kind] || (M.allFilter[kind] = { q: '', who: '' });
    var all = M.allEntries(kind), filtered = M.filteredAllEntries(kind);
    var opts = '<option value="">👤 전체 작성자</option>' + M.authorOptions(kind).map(function (o) {
      return '<option value="' + C.esc(o.key) + '"' + (f.who === o.key ? ' selected' : '') + '>' + C.esc(o.label) + '</option>';
    }).join('');
    var head = '<div class="all-list-head"><div class="sub-title">' + (isPiece ? '📚 전체 참가자 조각말씀 모아보기' : '🙏 전체 참가자 감사일기 모아보기') +
      ' <span class="muted small" id="all' + cap + 'Count">' + (filtered.length === all.length ? all.length : filtered.length + '/' + all.length) + '건</span></div></div>';
    var bar = '<div class="all-filter" id="all' + cap + 'Filter">' +
      '<select class="input sm all-who" id="all' + cap + 'Who" aria-label="작성자 필터" onchange="TG.missions.setAllFilter(\'' + kind + '\',\'who\',this.value)">' + opts + '</select>' +
      '<input class="input sm all-q" id="all' + cap + 'Q" type="search" autocomplete="off" placeholder="🔍 단어 검색 (본문·링크 제목)" value="' + C.esc(f.q || '') + '" oninput="TG.missions.setAllFilter(\'' + kind + '\',\'q\',this.value)">' +
      '</div>';
    return head + bar + '<div class="all-wrap" id="all' + cap + 'Wrap">' + M.allListItemsHtml(kind) + '</div>';
  };
  M.refreshAllList = function (kind) {
    var cap = kind === 'piece' ? 'Piece' : 'Thanks';
    var wrap = C.$('all' + cap + 'Wrap'); if (!wrap) return;
    wrap.innerHTML = M.allListItemsHtml(kind);
    var cnt = C.$('all' + cap + 'Count');
    if (cnt) {
      var n = M.filteredAllEntries(kind).length, total = M.allEntries(kind).length;
      cnt.textContent = (n === total ? total : n + '/' + total) + '건';
    }
  };
  M.setAllFilter = function (kind, field, value) {
    if (!M.allFilter[kind]) M.allFilter[kind] = { q: '', who: '' };
    field = field === 'who' ? 'who' : 'q';
    M.allFilter[kind][field] = String(value == null ? '' : value);
    M.allPieceShown = M.ALL_STEP; M.allThanksShown = M.ALL_STEP;
    if (C.saveRoute) C.saveRoute();
    M.refreshAllList(kind);
  };
  M.resetAllFilter = function (kind) {
    M.allFilter[kind] = { q: '', who: '' };
    M.allPieceShown = M.ALL_STEP; M.allThanksShown = M.ALL_STEP;
    if (C.saveRoute) C.saveRoute();
    if (M.sheetKey) M.renderSheetBody();
  };
  /* 1223-22: 미션 화면 상태 — 주차 정산 선택 주·기간 모드 · 연별 벌금 연도 · 모아보기 작성자/검색어 · 피드 필터 */
  M.viewState = function () {
    var f = M.allFilter || {};
    var cp = function (x) { return { q: String((x && x.q) || ''), who: String((x && x.who) || '') }; };
    var fy = Number(M.periodYear);
    return {
      periodKind: (M.periodKind === 'cum' || M.periodKind === 'year' || M.periodKind === 'all') ? 'cum' : 'weekpick',
      periodWeek: C.isYmd(M.periodWeek) ? M.periodWeek : '',
      fineYear: (isFinite(fy) && fy >= M.FINE_YEAR_MIN && fy <= M.FINE_YEAR_MAX) ? fy : 0,
      feedKind: ['all', 'piece', 'mcheyne', 'thanks', 'prayer'].indexOf(M.feedKind) >= 0 ? M.feedKind : 'all',
      allFilter: { piece: cp(f.piece), thanks: cp(f.thanks) }
    };
  };
  M.restoreViewState = function (v) {
    if (!v || typeof v !== 'object') return false;
    if (v.periodKind === 'cum' || v.periodKind === 'year' || v.periodKind === 'all') M.periodKind = 'cum';
    else if (v.periodKind === 'weekpick') M.periodKind = 'weekpick';
    if (C.isYmd(v.periodWeek)) M.periodWeek = C.weekStart(v.periodWeek);
    var y = Number(v.fineYear);
    if (isFinite(y) && y >= M.FINE_YEAR_MIN && y <= M.FINE_YEAR_MAX) M.periodYear = y;
    if (['all', 'piece', 'mcheyne', 'thanks', 'prayer'].indexOf(v.feedKind) >= 0) M.feedKind = v.feedKind;
    if (v.allFilter && typeof v.allFilter === 'object') {
      ['piece', 'thanks'].forEach(function (k) {
        var s = v.allFilter[k];
        if (s && typeof s === 'object') M.allFilter[k] = { q: typeof s.q === 'string' ? s.q.slice(0, 100) : '', who: typeof s.who === 'string' ? s.who : '' };
      });
    }
    return true;
  };

  /* ---------------- 화면 ---------------- */
  /* 미션 설정 탭은 오너·관리자만. 직접 호출·상태 지정 시 내 미션으로 되돌리고 차단 */
  M.canOpenConfig = function () { return C.auth.isAdmin(); };
  M.setView = function (v) {
    if (v === 'config' && !M.canOpenConfig()) {
      C.toast('오너·관리자만 열 수 있습니다.', 'info');
      v = 'mine';
    }
    C.ui.mView = v;
    C.saveRoute();
    if (M.sheetKey) M.closeMission(true);
    M.render(C.$('app'));
  };
  M.openPrayer = function () {
    C.ui.mView = 'mine'; M.render(C.$('app'));
    M.openMission('prayer');
  };

  M.render = function (root) {
    if (!root) return;
    var v = C.ui.mView || 'mine';
    var canCfg = M.canOpenConfig();
    if (v === 'config' && !canCfg) {
      C.ui.mView = 'mine';
      C.toast('오너·관리자만 열 수 있습니다.', 'info');
      v = 'mine';
    }
    var seg = '<div class="seg m-seg">' +
      '<button class="seg-btn' + (v === 'mine' ? ' active' : '') + '" data-view="mine" onclick="TG.missions.setView(\'mine\')">내 미션</button>' +
      '<button class="seg-btn' + (v === 'all' ? ' active' : '') + '" data-view="all" onclick="TG.missions.setView(\'all\')">전체 현황 · 벌금</button>' +
      (canCfg ? '<button class="seg-btn' + (v === 'config' ? ' active' : '') + '" data-view="config" onclick="TG.missions.setView(\'config\')">미션 설정</button>' : '') +
      '</div>';
    var body = v === 'all' ? M.renderAll() : (v === 'config' ? M.renderConfig() : M.renderMine());
    root.innerHTML = '<div class="page mission-page" data-mv="' + v + '">' + seg + body + '</div>';
    if (v === 'mine') {
      var s = M.prState();
      if (s.running) { M.startTicker(); M.prTick(); }
    }
    C._renderedVersion = C.dataVersion;
    /* 1225-95: 미션 탭에 들어올 때마다(최소 4초 간격) 서버 최신값으로 갱신 */
    try { M.refreshFromServer('', 4000); } catch (eRF) {}
  };

  /* ---------------- 미션 팝업 시트 ---------------- */
  var SHEET_TITLES = {
    mcheyne: { icon: '📚', title: '성경읽기', sub: '맥체인 + 오늘의 성경' },
    prayer: { icon: '⏱', title: '기도 10분', sub: '오늘 누적 스톱워치' },
    piece: { icon: '📖', title: '조각말씀 나누기', sub: '오늘의 조각말씀 묵상' },
    thanks: { icon: '🙏', title: '감사일기', sub: '감사 제목·내용' }
  };
  M.SHEET_TITLES = SHEET_TITLES;
  M.sheetRoot = function (create) {
    var r = C.$('sheetRoot');
    if (!r && create) {
      r = document.createElement('div'); r.id = 'sheetRoot';
      (document.body || document.documentElement).appendChild(r);
    }
    return r;
  };
  M.sheetOpen = function () { return !!M.sheetKey; };

  /* ---------------- 주간 미션 현황 (홈 → 주간 현황 팝업 시트) ---------------- */
  M.weeklyStatus = function () {
    var today = C.today(), cfg = M.cfg();
    var wkS = C.weekStart(today), wkE = C.weekEnd(today);
    var startOf = C.isYmd(cfg.startDate) ? cfg.startDate : today;
    var from = wkS > startOf ? wkS : startOf;
    var days = [];
    for (var d = from; d <= today; d = C.addDays(d, 1)) days.push(d);
    var users = M.participants().map(function (u) {
      var row = { key: u.key, name: u.name || u.id || '(이름 없음)', role: u.role, cells: {} };
      M.DEFS.forEach(function (def) {
        var freq = cfg[def.k].freq;
        var set = M.datesWith(def.k, u.key);
        if (freq === 'weekly') {
          var target = cfg[def.k].weeklyTarget, cnt = 0;
          for (var i = 0; i < days.length; i++) { if (set[days[i]]) cnt++; }
          var done = cnt >= target;
          var wTxt = done ? 'O' : (target > 1 ? cnt + '/' + target : '진행 중');
          row.cells[def.k] = { kind: 'weekly', done: done, count: cnt, target: target, total: target, text: wTxt, cls: done ? 'done' : (target > 1 && cnt > 0 ? 'part' : 'doing') };
        } else {
          var n = 0;
          for (var j = 0; j < days.length; j++) { if (set[days[j]]) n++; }
          var total = days.length;
          row.cells[def.k] = { kind: 'daily', count: n, total: total, todayDone: !!set[today], text: n + '/' + total, cls: (total && n === total) ? 'done' : (n > 0 ? 'part' : 'zero') };
        }
      });
      return row;
    });
    return { today: today, weekStart: wkS, weekEnd: wkE, from: from, days: days, cfg: cfg, users: users };
  };
  M.weeklyStatusHtml = function (ws) {
    ws = ws || M.weeklyStatus();
    var head = '<tr><th>이름</th>' + M.DEFS.map(function (d) { return '<th>' + C.esc(M.TINY[d.k]) + '</th>'; }).join('') + '</tr>';
    var body = ws.users.length ? ws.users.map(function (u) {
      return '<tr data-key="' + C.esc(u.key) + '"><td class="ws-name">' + C.esc(u.name) + '</td>' +
        M.DEFS.map(function (d) {
          var c = u.cells[d.k];
          var ttl = d.name + ' · ' + (c.kind === 'weekly' ? ('주 ' + c.total + '회 목표 중 ' + c.count + '회' + (c.done ? ' 완료' : '')) : c.count + '/' + c.total + '일 완료');
          return '<td><span class="ws-out ' + c.cls + '" title="' + C.esc(ttl) + '">' + C.esc(c.text) + '</span></td>';
        }).join('') + '</tr>';
    }).join('') : '<tr><td colspan="5" class="ws-empty">참여자가 없습니다.</td></tr>';
    var wkNote = M.DEFS.filter(function (d) { return ws.cfg[d.k].freq === 'weekly'; }).map(function (d) { return M.TINY[d.k] + ' 주 ' + ws.cfg[d.k].weeklyTarget + '회'; }).join(' · ');
    return '<div class="ws-meta">' + C.fmtShort(ws.weekStart) + ' ~ ' + C.fmtShort(ws.weekEnd) + ' · 오늘까지 ' + ws.days.length + '일 기준 · <b>매일 미션</b> 완료 일수 · <b>주 N회 미션</b> 완료 일수/목표(달성 시 O)' + (wkNote ? ' · ' + C.esc(wkNote) : '') + '</div>' +
      '<div class="table-wrap"><table class="ws-tbl" id="weeklyStatusTbl"><thead>' + head + '</thead><tbody>' + body + '</tbody></table></div>' +
      '<div class="foot-note">이번 주(월~일) 기준 · 지난 날짜에 기록한 완료도 진행으로 표시 · 벌금 정산은 별도</div>' +
      M.weekRaceHtml(ws.weekStart) +
      '<div class="ws-foot"><button type="button" class="btn primary" id="weeklyGoAllBtn" onclick="TG.missions.viewAllFromWeekly()">전체 정산 보기 →</button></div>';
  };
  M.openWeeklyStatusSheet = function () {
    if (M.sheetKey === 'weekly' && C.$('missionSheet')) { M.renderSheetBody(); try { M.refreshFromServer('weekly', 0, true); } catch (eRF) {} return; }
    if (M.sheetKey) M.closeMission(true);
    var me = C.auth.me(); if (!me) return;
    M.sheetKey = 'weekly';
    var root = M.sheetRoot(true);
    root.innerHTML = '<div class="sheet-bg modal-enter" id="missionSheet" onclick="if(event.target===this)TG.missions.requestCloseSheet()">' +
      '<div class="sheet-box modal-enter" role="dialog" aria-modal="true" aria-label="주간 미션 현황">' +
      '<div class="sheet-head"><div class="sheet-title" id="sheetTitle"></div>' +
      '<button type="button" class="icon-btn sheet-close" id="sheetCloseBtn" aria-label="닫기" onclick="TG.missions.requestCloseSheet()">✕</button></div>' +
      '<div class="sheet-body" id="sheetBody"></div>' +
      '<div class="sheet-confirm" id="sheetConfirm" hidden></div>' +
      '</div></div>';
    try { document.body.classList.add('sheet-open'); } catch (e) {}
    M.renderSheetBody();
    if (C.saveOpenSheet) C.saveOpenSheet({ kind: 'mission', key: 'weekly' });
    C.pushLayer({ id: 'mission:weekly', close: function () { M.closeMission(true); } });
    /* 1225-95: 주간 현황 시트도 열 때 미션 데이터를 서버 최신값으로 */
    try { M.refreshFromServer('weekly', 0, true); } catch (eRF) {}
  };
  M.viewAllFromWeekly = function () {
    if (M.sheetKey) M.closeMission(true);
    if (C.ui) C.ui.mView = 'all';
    M.periodKind = 'weekpick'; M.periodWeek = C.weekStart(C.today());
    if (C.app && C.app.go) C.app.go('mission');
    else M.render(C.$('app'));
  };

  /* ---------------- 1225-71: 주간 순위 레이스 (재미용 · 선택 주 월~일 기준 · 매주 월요일 리셋) ---------------- */
  /* 별도 DB 저장/초기화 없이 선택한 주([월, 일])의 기록만으로 계산한다 — 다음 주가 되면 자동으로 전원 0% 출발선.
     달성률 = 그 주 미션별 완료 일수(하루 1회 인정 · 목표 상한) 합계 / 그 주 목표 합계(일별 7회 · 주 N회).
     1225-69의 M.datesWith 를 그대로 써서 성경읽기는 5본문(맥체인 4 + 오늘의 성경) 완료 기준이다. */
  M.RACE_LANES = 4;
  M.raceOpen = false;
  M.raceShortName = function (name) {
    var s = String(name == null ? '' : name).trim();
    s = s.replace(/([가-힣])\s*[bBsS]$/, '$1');
    if (s.length > 4) s = s.slice(0, 4);
    return s || '?';
  };
  /* [from, to] 날짜별 마지막 기록 시각(ms) — 기존 DB의 createdAt/updatedAt/completedAt/_meta.completedAt 사용 (없으면 0) */
  M.raceDayTs = function (kind, ukey, from, to) {
    var out = {};
    var put = function (d, ts) { if (ts && ts > (out[d] || 0)) out[d] = ts; };
    if (kind === 'piece' || kind === 'thanks') {
      var col = kind === 'piece' ? C.data.together_mission_piece : C.data.together_mission_thanks;
      for (var id in col) {
        var e = col[id]; if (!e || e.userKey !== ukey) continue;
        var d = e.date; if (!C.isYmd(d) || d < from || d > to) continue;
        put(d, Number(e.createdAt) || Number(e.updatedAt) || 0);
      }
    } else if (kind === 'prayer') {
      var p = (C.data.together_mission_prayer || {})[ukey] || {};
      for (var d2 in p) {
        if (!C.isYmd(d2) || d2 < from || d2 > to) continue;
        var day = p[d2] || {};
        for (var k in day) {
          var rec = day[k]; if (!rec) continue;
          if (!M.prayerRecDone(rec)) continue;   // 1225-102: 진행 중·10분 미만 기록은 주간 레이스에서 제외
          put(d2, (rec && typeof rec === 'object') ? (Number(rec.completedAt) || 0) : 0);
        }
      }
    } else if (kind === 'mcheyne') {
      var m = (C.data.together_mission_mcheyne || {})[ukey] || {};
      for (var d3 in m) {
        if (d3 === '_period' || d3 === '_todayBible') continue;
        if (!C.isYmd(d3) || d3 < from || d3 > to) continue;
        if (!M.mcheyneDayDone(ukey, d3)) continue;
        var ts = 0;
        for (var i = 0; i < 4; i++) {
          var info = M.mcheyneSlotInfo(ukey, d3, i);
          if (info.done && info.completedAt > ts) ts = info.completedAt;
        }
        put(d3, ts);
      }
    }
    return out;
  };
  /* 시각이 없는 옛 기록은 그 날짜의 끝(23:59:59.999)으로 간주 — 날짜 순서는 유지된다 */
  M.raceFallbackTs = function (ymd) {
    if (!C.isYmd(ymd)) return 0;
    return C.parseYmd(ymd).getTime() + 86399999;
  };
  M.weekRace = function (ws) {
    var start = C.weekStart(C.isYmd(ws) ? ws : C.today());
    var end = C.addDays(start, 6);
    var cfg = M.cfg();
    var users = M.participants();
    var total = 0;
    M.DEFS.forEach(function (d) { total += M.clampTarget(cfg[d.k].weeklyTarget, 1); });
    var items = users.map(function (u, idx) {
      var achieved = 0, allDone = total > 0, finishedAt = 0, byMission = {};
      M.DEFS.forEach(function (d) {
        var goal = M.clampTarget(cfg[d.k].weeklyTarget, 1);
        var set = M.datesWith(d.k, u.key);
        var dates = [];
        for (var dt = start; dt <= end; dt = C.addDays(dt, 1)) { if (set[dt]) dates.push(dt); }
        var cnt = dates.length, hit = Math.min(cnt, goal);
        achieved += hit;
        var doneM = cnt >= goal;
        byMission[d.k] = { count: cnt, goal: goal, done: doneM };
        if (!doneM) { allDone = false; return; }
        /* 그 미션 목표를 채운 날 = 목표 번째 완료 날짜 → 그날의 마지막 기록 시각 */
        var compDate = dates[goal - 1];
        var tsMap = M.raceDayTs(d.k, u.key, start, end);
        var ts = tsMap[compDate] || M.raceFallbackTs(compDate);
        if (ts > finishedAt) finishedAt = ts;
      });
      var finished = allDone && total > 0;
      var pct = total > 0 ? Math.min(100, Math.round(achieved / total * 100)) : 0;
      if (finished) pct = 100;
      return {
        key: u.key, name: u.name || u.id || '(이름 없음)', shortName: M.raceShortName(u.name || u.id || ''), role: u.role,
        achieved: achieved, total: total, pct: pct, finished: finished, finishedAt: finished ? finishedAt : 0, byMission: byMission, idx: idx
      };
    });
    /* 정렬: 100% 완료자 먼저(먼저 도달한 순) → 미완료는 달성률·완료 횟수 높은 순 → 동률은 참여자 순서(이름 가나다) 유지 */
    items.sort(function (a, b) {
      if (a.finished && b.finished) return (a.finishedAt - b.finishedAt) || (a.idx - b.idx);
      if (a.finished !== b.finished) return a.finished ? -1 : 1;
      return (b.pct - a.pct) || (b.achieved - a.achieved) || (a.idx - b.idx);
    });
    items.forEach(function (it, i) {
      it.rank = i + 1;
      it.showRank = it.finished || it.pct > 0;
    });
    return { weekStart: start, weekEnd: end, isThis: start === C.weekStart(C.today()), total: total, users: items };
  };
  M.raceRankHtml = function (it) {
    if (!it.showRank) return '<span class="wk-rank none" title="아직 출발 전">–</span>';
    var cls = 'wk-rank r' + (it.rank <= 4 ? it.rank : 4);
    return '<span class="' + cls + '" data-rank="' + it.rank + '">' + it.rank + '위</span>';
  };
  /* 1225-90: 주간 레이스 인라인 SVG 스프린터·트랙 — 상태(출발 전·질주·완주)와 순위별 배색 */
  M.raceState = function (it) {
    if (it.finished || it.pct >= 100) return 'finish';
    return it.pct > 0 ? 'run' : 'idle';
  };
  M.RACE_PALETTES = [
    { kit: '#f5b31c', kitD: '#b45309', acc: '#d97706' }, /* 1위 골드 */
    { kit: '#4f8ff7', kitD: '#1e3a8a', acc: '#2563eb' }, /* 2위 블루·실버 */
    { kit: '#f47c6b', kitD: '#9a3412', acc: '#ea580c' }, /* 3위 코랄·브론즈 */
    { kit: '#2ba89b', kitD: '#334155', acc: '#0f766e' }  /* 4위~ 틸·슬레이트 */
  ];
  M.RACE_PALETTE_IDLE = { kit: '#a9b7c8', kitD: '#64748b', acc: '#94a3b8' };
  M.racePalette = function (it) {
    if (!it.showRank || it.pct <= 0) return M.RACE_PALETTE_IDLE;
    return M.RACE_PALETTES[Math.min(it.rank, 4) - 1];
  };
  /* 관절(팔·다리·상체·머리·머리띠)이 분리된 스프린터 SVG — 배색은 .wk-lane 의 --kit/--kit-d/--acc 상속 */
  M.raceRunnerSvg = function (it) {
    var st = M.raceState(it);
    var rank = it.showRank && it.pct > 0 ? Math.min(it.rank, 4) : 0;
    var label = st === 'finish' ? '결승선을 통과해 두 팔을 번쩍 든 달리기 선수' : (st === 'idle' ? '출발선에서 웅크린 달리기 선수' : '전력으로 달리는 선수');
    var crown = rank === 1 ? '<path class="wk-crown" d="M22.8 8 L24.2 3.6 L27 5.8 L29.1 1.9 L31.2 5.8 L34 3.6 L35.4 8 Z"/>' : '';
    var num = rank ? '<text class="wk-num" x="27.8" y="28.2" text-anchor="middle">' + rank + '</text>' : '';
    return '<span class="wk-speed" aria-hidden="true"><i></i><i></i><i></i></span>' +
      '<svg class="wk-svg" viewBox="0 0 48 48" role="img" aria-label="' + label + '">' +
        '<ellipse class="wk-shadow" cx="26.5" cy="45" rx="11.5" ry="2.5"/>' +
        '<g class="wk-sprinter">' +
          '<g class="wk-arm wk-arm-b">' +
            '<path class="wk-limb wk-skin-b" d="M29.4 22.4 L27.6 28.6"/>' +
            '<g class="wk-fore"><path class="wk-limb wk-skin-b" d="M27.6 28.6 L33.2 29.4"/></g>' +
            '<circle class="wk-sleeve wk-sleeve-b" cx="29.4" cy="22.4" r="2.6"/>' +
          '</g>' +
          '<g class="wk-leg wk-leg-b">' +
            '<path class="wk-limb wk-skin-b" d="M26.8 31.6 L27.9 37.6"/>' +
            '<g class="wk-shin">' +
              '<path class="wk-limb wk-skin-b" d="M27.9 37.6 L27.2 42.6"/>' +
              '<path class="wk-shoe wk-shoe-b" d="M23.4 42.2 h7 q3.2 0 3.2 2.2 v1 h-10.2 z"/>' +
              '<path class="wk-sole" d="M23.4 45.4 h10.2 v.7 h-10.2 z"/>' +
            '</g>' +
          '</g>' +
          '<g class="wk-leg wk-leg-a">' +
            '<path class="wk-limb" d="M26.8 31.6 L27.9 37.6"/>' +
            '<g class="wk-shin">' +
              '<path class="wk-limb" d="M27.9 37.6 L27.2 42.6"/>' +
              '<path class="wk-shoe" d="M23.4 42.2 h7 q3.6 0 3.6 2.4 v1 h-10.6 z"/>' +
              '<path class="wk-sole" d="M23.4 45.6 h10.6 v.6 h-10.6 z"/>' +
            '</g>' +
          '</g>' +
          '<path class="wk-shorts" d="M22.6 30.2 Q27.2 32.6 32 31 L31.2 35.5 Q28.2 36.3 26.2 35 L25 33.8 L23.8 35.2 Q22.4 35 21.6 34.2 Z"/>' +
          '<path class="wk-jersey" d="M23.6 20.6 Q28 18.2 33.2 21 L31.6 32.4 Q26.8 34.4 22.8 31.4 Z"/>' +
          '<path class="wk-collar" d="M25.4 20.7 Q28.6 22.3 32 21.3"/>' +
          num +
          '<circle class="wk-face" cx="28.6" cy="14.4" r="6.7"/>' +
          '<path class="wk-hair" d="M21.8 13.6 Q21.6 6.6 28.6 6.2 Q34.6 6.2 35.3 11.6 Q31 9.8 26.6 10.8 Q23.6 11.6 21.8 14.4 Z"/>' +
          '<circle class="wk-eye" cx="32" cy="15" r="1.05"/>' +
          '<path class="wk-smile" d="M30.8 17.4 Q32.4 18.9 33.9 17.2"/>' +
          '<path class="wk-band" d="M21.6 12.8 Q28.2 9 35.3 12.2 L35.1 14.8 Q28.5 11.8 21.9 15.4 Z"/>' +
          crown +
          '<path class="wk-ribbon wk-rb1" d="M21.8 13.4 L11.6 9.2 L12.6 12.2 L21.8 15.6 Z"/>' +
          '<path class="wk-ribbon wk-rb2" d="M21.8 15 L12.2 16.6 L13.2 19.2 L22 17.2 Z"/>' +
          '<g class="wk-arm wk-arm-a">' +
            '<path class="wk-limb" d="M29.4 22.4 L27.6 28.6"/>' +
            '<g class="wk-fore"><path class="wk-limb" d="M27.6 28.6 L33.2 29.4"/></g>' +
            '<circle class="wk-sleeve" cx="29.4" cy="22.4" r="2.6"/>' +
          '</g>' +
        '</g>' +
      '</svg>' +
      (st === 'finish' ? '<span class="wk-spark" aria-hidden="true"><i></i><i></i><i></i></span>' : '');
  };
  M.weekRaceHtml = function (ws) {
    var race = M.weekRace(ws);
    var start = race.weekStart, end = race.weekEnd;
    var title = race.isThis ? '이번 주 레이스' : (C.fmtShort(start) + '~' + C.fmtShort(end) + ' 주간 레이스');
    var list = race.users;
    var more = list.length > M.RACE_LANES;
    var shown = (M.raceOpen || !more) ? list : list.slice(0, M.RACE_LANES);
    var lanes = shown.length ? shown.map(function (it, i) {
      var p = Math.max(0, Math.min(100, it.pct)) / 100;
      var st = M.raceState(it);
      var pal = M.racePalette(it);
      return '<div class="wk-lane wk-st-' + st + '" data-user="' + C.esc(it.key) + '" data-rank="' + it.rank + '" data-pct="' + it.pct + '" data-finished="' + (it.finished ? '1' : '0') + '" data-state="' + st + '" style="--acc:' + pal.acc + ';--kit:' + pal.kit + ';--kit-d:' + pal.kitD + ';--p:' + p.toFixed(4) + '">' +
        M.raceRankHtml(it) +
        '<div class="wk-track">' +
          '<span class="wk-tick" style="--x:.25" aria-hidden="true"></span>' +
          '<span class="wk-tick" style="--x:.5" aria-hidden="true"></span>' +
          '<span class="wk-tick" style="--x:.75" aria-hidden="true"></span>' +
          '<span class="wk-finish" aria-hidden="true"></span>' +
          (it.finished ? '<span class="wk-tape" aria-hidden="true"></span>' : '') +
          '<div class="wk-runner" data-state="' + st + '" style="--p:' + p.toFixed(4) + '">' +
            '<span class="wk-tag">' + C.esc(it.shortName) + '</span>' +
            M.raceRunnerSvg(it) +
          '</div>' +
        '</div>' +
        '<span class="wk-pct' + (it.finished ? ' full' : '') + '">' + it.pct + '%</span>' +
        '</div>';
    }).join('') : '<div class="empty wk-race-empty">참여자가 없습니다.</div>';
    var toggle = more ? '<button type="button" class="wk-more" id="wkRaceMore" onclick="TG.missions.toggleRaceAll()">' + (M.raceOpen ? '접기' : '전체 ' + list.length + '명 보기') + '</button>' : '';
    return '<div class="card wk-race" id="weekRaceCard" data-week="' + start + '">' +
      '<div class="card-head"><div><div class="card-title">🏃 ' + C.esc(title) + '</div>' +
      '<div class="card-sub">매주 월요일 리셋 · 100% 먼저 도달한 순서 · 미도달 시 달성률 순</div></div></div>' +
      '<div class="wk-lanes" id="weekRaceLanes">' + lanes + '</div>' + toggle +
      '<div class="foot-note">' + C.esc(C.fmtShort(start) + ' ~ ' + C.fmtShort(end)) + ' 완료 기준 · 달성률 = 그 주 목표(일별 7회 · 주 N회) 합계 대비 · 100% 먼저 도달한 순서 · 미도달 시 달성률 순</div>' +
      '</div>';
  };
  M.toggleRaceAll = function () {
    M.raceOpen = !M.raceOpen;
    if (M.sheetKey === 'weekly') M.renderSheetBody();
    if (C.$('app') && C.ui && C.ui.tab === 'mission' && (C.ui.mView || 'mine') === 'all') M.render(C.$('app'));
  };

  M.openMission = function (k) {
    if (!M.defOf(k)) return;
    if (M.sheetKey === k && C.$('missionSheet')) { M.renderSheetBody(); return; }
    if (M.sheetKey) M.closeMission(true);
    var me = C.auth.me(); if (!me) return;
    if (k === 'mcheyne') {
      if (!M.mcDate || !C.isYmd(M.mcDate)) M.mcDate = C.today();
      if (!M.mcMonth) M.mcMonth = M.mcDate.slice(0, 7);
      M.mcCalOpen = false; // 달력은 열 때만 생성(지연 렌더)
    }
    if (k === 'piece') M.editingPiece = null;
    if (k === 'thanks') M.editingThanks = null;
    M.sheetKey = k;
    /* 1223-22: 같은 탭 새로고침 시 이 팝업을 그대로 복원하도록 기록 (안전한 조회 팝업만) */
    if (C.saveOpenSheet) {
      var rec = { kind: 'mission', key: k };
      if (k === 'mcheyne') { rec.date = M.mcDate; rec.month = M.mcMonth; }
      C.saveOpenSheet(rec);
    }
    var root = M.sheetRoot(true);
    root.innerHTML = '<div class="sheet-bg modal-enter" id="missionSheet" onclick="if(event.target===this)TG.missions.requestCloseSheet()">' +
      '<div class="sheet-box modal-enter" role="dialog" aria-modal="true" aria-label="' + C.esc(SHEET_TITLES[k].title) + ' 미션">' +
      '<div class="sheet-head"><div class="sheet-title" id="sheetTitle"></div>' +
      '<button type="button" class="icon-btn sheet-close" id="sheetCloseBtn" aria-label="닫기" onclick="TG.missions.requestCloseSheet()">✕</button></div>' +
      '<div class="sheet-body" id="sheetBody"></div>' +
      '<div class="sheet-confirm" id="sheetConfirm" hidden>' +
      '<div class="sheet-confirm-box"><div class="sheet-confirm-msg">작성 중인 내용을 닫을까요?</div>' +
      '<div class="sheet-confirm-sub">저장하지 않은 내용은 사라집니다.</div>' +
      '<div class="btn-row sheet-confirm-actions"><button type="button" class="btn primary" id="sheetStayBtn" onclick="TG.missions.staySheet()">계속 작성</button>' +
      '<button type="button" class="btn ghost" id="sheetDiscardBtn" onclick="TG.missions.discardSheet()">닫기</button></div></div></div>' +
      '</div></div>';
    try { document.body.classList.add('sheet-open'); } catch (e) {}
    M.renderSheetBody();
    C.pushLayer({
      id: 'mission:' + k,
      dirty: function () { return M.sheetDirty(); },
      askClose: function () { M.showSheetConfirm(); },
      close: function () { M.closeMission(true); }
    });
    /* 1225-95: 시트를 열 때 해당 미션 경로를 서버 최신값으로 갱신 — 바뀌면 목록·현황을 바로 다시 그린다 (열기는 명시적 동작이라 스로틀 무시) */
    try { M.refreshFromServer(k, 0, true); } catch (eRF) {}
  };

  /* 저장 안 된 입력이 있는지 (조각말씀·감사일기 작성/수정 중) */
  M.sheetDirty = function () {
    if (!M.sheetKey) return false;
    if (M.sheetKey === 'piece') {
      var b = M._pieceBase || { link: '', text: '' };
      return C.val('pieceText') !== (b.text || '') || C.val('pieceLink') !== (b.link || '') || C.val('pieceLinkTitle') !== (b.linkTitle || '');
    }
    if (M.sheetKey === 'thanks') {
      var t = M._thanksBase || { title: '', text: '' };
      return C.val('thanksTitle') !== (t.title || '') || C.val('thanksText') !== (t.text || '');
    }
    return false;
  };
  M.showSheetConfirm = function () {
    var el = C.$('sheetConfirm'); if (!el) return;
    el.hidden = false; el.removeAttribute('hidden'); el.style.display = 'flex';
  };
  M.hideSheetConfirm = function () {
    var el = C.$('sheetConfirm'); if (!el) return;
    el.hidden = true; el.style.display = 'none';
  };
  M.staySheet = function () { M.hideSheetConfirm(); };
  M.discardSheet = function () { M.hideSheetConfirm(); M.closeMission(); };
  /* ✕ / 배경 탭: 작성 중 내용이 있으면 확인 한 번, 아니면 바로 닫기 */
  M.requestCloseSheet = function () {
    if (!M.sheetKey) return;
    if (M.sheetDirty()) { M.showSheetConfirm(); return; }
    M.closeMission();
  };
  M.closeMission = function (immediate) {
    if (!M.sheetKey) return;
    if (C.bible && C.bible.isOpen && C.bible.isOpen()) { try { C.bible.close(true); } catch (e) {} }
    var layer = C.dropLayer ? C.dropLayer('mission:' + M.sheetKey) : null;
    if (layer && C._releaseHistory) C._releaseHistory(layer);
    var bg = C.$('missionSheet');
    M.sheetKey = null; M.editingPiece = null; M.editingThanks = null;
    M._pieceBase = null; M._thanksBase = null;
    if (C.saveOpenSheet) { try { C.saveOpenSheet(null); } catch (e0) {} }
    M.hideSheetConfirm();
    try { document.body.classList.remove('sheet-open'); } catch (e) {}
    var reduce = false;
    try { reduce = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches); } catch (e) {}
    if (bg && !immediate && !reduce) {
      bg.classList.remove('modal-enter'); bg.classList.add('modal-leave');
      var box = bg.querySelector ? bg.querySelector('.sheet-box') : null;
      if (box) { box.classList.remove('modal-enter'); box.classList.add('modal-leave'); }
      setTimeout(function () { if (bg.parentNode) bg.parentNode.removeChild(bg); }, 170);
    } else if (bg && bg.parentNode) bg.parentNode.removeChild(bg);
  };

  M.renderSheetBody = function () {
    var k = M.sheetKey; if (!k) return;
    var body = C.$('sheetBody'); if (!body) return;
    var me = C.auth.me(); if (!me) return;
    if (k === 'weekly') {
      var ws = M.weeklyStatus();
      var tw = C.$('sheetTitle');
      if (tw) tw.innerHTML = '📊 주간 미션 현황<span class="sheet-sub">' + C.fmtShort(ws.weekStart) + ' ~ ' + C.fmtShort(ws.weekEnd) + ' · 참가자 ' + ws.users.length + '명</span>';
      body.innerHTML = M.weeklyStatusHtml(ws);
      return;
    }
    var cfg = M.cfg(), today = C.today();
    var cy = M.cycleStatus(me.key), st = cy.status[k];
    var weekly = cfg[k].freq === 'weekly';
    var wt = cfg[k].weeklyTarget, wInfo = cy.weeklyInfo ? cy.weeklyInfo[k] : null;
    var doneLbl = weekly ? '이번 주 완료 ✓' : '오늘 완료 ✓';
    var subTxt = st === 'done' ? '<span class="ok-text">' + doneLbl + '</span>' : (st === 'doing' ? (weekly && wt > 1 ? '주 ' + wt + '회 중 ' + ((wInfo && wInfo.count) || 0) + '회' : '진행 중') : '미완료');
    var titleEl = C.$('sheetTitle');
    if (titleEl) {
      titleEl.innerHTML = SHEET_TITLES[k].icon + ' ' + SHEET_TITLES[k].title +
        '<span class="sheet-sub">' + SHEET_TITLES[k].sub + ' · ' + M.freqLabel(cfg[k].freq, wt) + (weekly ? ' (월~일)' : '') + ' · 벌금 ' + C.won(cfg[k].fine) + ' · ' + subTxt + '</span>';
    }
    /* 1225-89: 기도 시트를 다시 그려도 추가 입력칸에 치던 글·포커스·스크롤을 그대로 유지 */
    var prevAdd = { val: '', focused: false, top: 0 };
    if (k === 'prayer') {
      /* 1225-108: 어제 체크된 기도 제목은 시트를 그리기 전에 먼저 자동 전체해제 (로컬 반영은 동기) */
      try { M.resetStalePrayerTitles(me.key, today); } catch (ePt) {}
      var ai0 = C.$('prayerTitleInput');
      if (ai0) { prevAdd.val = String(ai0.value || ''); prevAdd.focused = (document.activeElement === ai0); }
      prevAdd.top = body.scrollTop || 0;
    }
    body.innerHTML = M.sheetBodyHtml(k, me, cfg, today);
    if (k === 'prayer') {
      M.prBindPrayerTitles();
      if (prevAdd.val || prevAdd.focused) {
        var ai = C.$('prayerTitleInput');
        if (ai) { if (prevAdd.val) ai.value = prevAdd.val; if (prevAdd.focused) { try { ai.focus(); } catch (e2) {} } }
      }
      if (prevAdd.top) { try { body.scrollTop = prevAdd.top; } catch (e3) {} }
      M.prTick();
    }
  };

  M.sheetBodyHtml = function (k, me, cfg, today) {
    if (k === 'mcheyne') return M.sheetMcheyneHtml(me);
    if (k === 'prayer') return M.sheetPrayerHtml(me, today);
    if (k === 'piece') return M.sheetPieceHtml();
    if (k === 'thanks') return M.sheetThanksHtml();
    return '';
  };

  /* ---------------- 성경 1독 달성률 (도넛 그래프 · 1225-70: 1독(1,189장) 달성 후에도 초과 누적) ---------------- */
  M.bibleStats = function (ukey, year) {
    var total = (C.bible && C.bible.TOTAL_CHAPTERS) || 1189;
    var set = {};
    var read = 0;
    var m = (C.data.together_mission_mcheyne || {})[ukey] || {};
    var range = M.activeRange(ukey, year);
    for (var ymd in m) {
      /* 1225-85·1225-101·1225-105: 1독 달성률은 해당 연도 1/1~12/31만 집계(year 를 주면 그 해, 생략 시 오늘 연도) — 년마다 1월 1일 새 1독으로 자동 초기화, 과거 기록은 DB에 그대로 남는다 */
      if (!M.inActiveRange(ymd, ukey, range.year)) continue;
      var refs = M.refsOf(ymd, ukey); if (!refs) continue;
      var s = M.mcheyneState(ukey, ymd);
      for (var i = 0; i < 4; i++) {
        if (!s[i]) continue;
        var keys = C.bible ? C.bible.chapterKeysOfRef(refs[i]) : [];
        /* 1225-70: 체크한 본문의 장 수를 그대로 누적 — 같은 장을 다시 읽어도 +1 (1,189장 상한 없음) */
        read += keys.length;
        for (var j = 0; j < keys.length; j++) set[keys[j]] = true;
      }
    }
    /* 1225-68: 「오늘의 성경」에서 체크한 장도 같은 누적 장수·고유 장 집합에 합친다 */
    var tbMap = m._todayBible || {};
    for (var tbd in tbMap) {
      if (!M.inActiveRange(tbd, ukey, range.year)) continue;
      if (!M.todayBibleState(ukey, tbd)) continue;
      var tbi = M.todayBibleOf(tbd); if (!tbi) continue;
      var tbKey = tbi.bookNum + ':' + tbi.chapter;
      var tbKeys = C.bible ? C.bible.chapterKeysOfRef(tbi.bookName + ' ' + tbi.chapter) : [];
      if (!tbKeys.length) tbKeys = [tbKey];
      read += tbKeys.length;
      for (var tj = 0; tj < tbKeys.length; tj++) set[tbKeys[tj]] = true;
    }
    var uniqueRead = Object.keys(set).length;
    var prog = M.mcProgress(ukey, range.year);
    /* 1225-70: 퍼센트 상한(Math.min(100, …)) 제거 — 105.1% · 141.1% 처럼 소수 첫째 자리까지 초과 표시 */
    var pct = total ? Math.round(read / total * 1000) / 10 : 0;
    var remain = Math.max(0, total - read);
    var overflow = Math.max(0, read - total);
    var lap = total ? Math.floor(read / total) : 0;
    return {
      year: range.year,
      total: total, read: read, uniqueRead: uniqueRead,
      remaining: remain, remain: remain, overflow: overflow, lap: lap, pct: pct,
      pct1: Math.min(100, pct), pct2: pct > 100 ? Math.min(100, pct - 100) : 0,
      pctText: pct.toFixed(1) + '%',
      daysDone: prog.done, daysTotal: 365
    };
  };
  M.donutHtml = function (ukey, year) {
    var b = M.bibleStats(ukey, year);
    var yLabel = C.esc(b.year + '년');
    var r = 34, c = 2 * Math.PI * r;
    var f1 = b.pct1, f2 = b.pct2;
    var over = b.pct > 100;
    var off = c * (1 - f1 / 100);
    var off2 = c * (1 - f2 / 100);
    var lapTxt = b.lap >= 2 ? b.lap + '독 완료' : '1독 완료';
    var centerSub = over ? '초과' : (b.pct >= 100 ? '1독 완료' : '달성');
    var remainLabel = b.read >= b.total ? '초과 읽음' : '남은 장수';
    var remainText = b.read >= b.total
      ? (b.overflow > 0 ? '+' + b.overflow.toLocaleString('ko-KR') + '장 (' + lapTxt + ')' : lapTxt)
      : b.remain.toLocaleString('ko-KR') + '장';
    /* 1225-70: 100% 초과 시 파란 1바퀴 위에 초과분(f2%)을 틸 #0f766e 호로 겹쳐 시계방향으로 더 채운다 */
    var overArc = over
      ? '<circle class="mc-donut-over" id="mcDonutOver" cx="44" cy="44" r="' + r + '" stroke-dasharray="' + c.toFixed(2) + '" stroke-dashoffset="' + off2.toFixed(2) + '" transform="rotate(-90 44 44)"></circle>'
      : '';
    var overBar = over
      ? '<div class="mc-donut-bar-over" id="mcDonutBarOver" style="width:' + f2.toFixed(1) + '%"></div>'
      : '';
    return '<div class="card mc-donut-card' + (over ? ' over' : '') + '" id="mcDonutCard">' +
      '<div class="mc-donut-svg-wrap">' +
        '<svg class="mc-donut" viewBox="0 0 88 88" role="img" aria-label="' + yLabel + ' 성경 1독 달성률 ' + C.esc(b.pctText) + '">' +
          '<circle class="mc-donut-track" cx="44" cy="44" r="' + r + '"></circle>' +
          '<circle class="mc-donut-fill" id="mcDonutFill" cx="44" cy="44" r="' + r + '" stroke-dasharray="' + c.toFixed(2) + '" stroke-dashoffset="' + off.toFixed(2) + '" transform="rotate(-90 44 44)"></circle>' +
          overArc +
        '</svg>' +
        '<div class="mc-donut-center' + (over ? ' over' : '') + '"><b id="mcDonutPct">' + C.esc(b.pctText) + '</b><span>' + centerSub + '</span></div>' +
      '</div>' +
      '<div class="mc-donut-info">' +
        '<div class="mc-donut-title" id="mcDonutTitle">📖 ' + yLabel + ' 성경 1독 달성률</div>' +
        '<div class="mc-donut-row"><span>읽은 장수</span><b id="mcDonutRead">' + b.read.toLocaleString('ko-KR') + ' / 1,189장</b></div>' +
        '<div class="mc-donut-row"><span>' + remainLabel + '</span><b id="mcDonutRemain">' + remainText + '</b></div>' +
        '<div class="mc-donut-row"><span>완료 일수</span><b id="mcDonutDays">' + b.daysDone + ' / 365일</b></div>' +
      '</div>' +
      '<div class="mc-donut-bar" id="mcDonutBar" role="progressbar" aria-label="' + yLabel + ' 성경 1독 달성률" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + Math.min(100, Math.round(b.pct)) + '">' +
        '<div class="mc-donut-bar-fill" id="mcDonutBarFill" style="width:' + f1.toFixed(1) + '%"></div>' +
        overBar +
      '</div>' +
    '</div>';
  };

  /* 1225-101: 「1독 기간 설정」 카드 제거 — 기간은 항상 그 해 1월 1일~12월 31일 자동 집계, 맥체인 본문은 매년 반복.
     (기존 mcheynePeriod 값은 DB 에 그대로 두고 코드에서 무시한다) */

  M.sheetMcheyneHtml = function (me) {
    var today = C.today();
    if (!M.mcDate || !C.isYmd(M.mcDate)) M.mcDate = today;
    var sel = M.mcDate;
    var refs = M.refsOf(sel, me.key);
    var st = M.mcheyneState(me.key, sel);
    /* 1225-69: 오늘의 성경이 있는 날은 필수 5본문(맥체인 4 + 오늘의 성경 1), 없는 날은 4본문 */
    var tbItem = M.todayBibleOf(sel);
    var tbDone = tbItem ? M.todayBibleState(me.key, sel) : false;
    var tbInfo = tbItem ? M.todayBibleInfo(me.key, sel) : null;
    var reqN = tbItem ? 5 : 4;
    var cnt = st.filter(Boolean).length + (tbDone ? 1 : 0);
    /* 1225-105: 그래프·하단 진도는 지금 보고 있는 날짜(sel)의 연도 기준 — 날짜를 돌리면 그 해 그래프로 즉시 바뀐다 */
    var prog = M.mcProgress(me.key, sel);
    var selYear = validYmd(sel) ? sel.slice(0, 4) : M._yearOf();
    /* 1225-56: 아직 오지 않은 날짜(내일 이후)는 체크 버튼을 잠근다 — 00:00 지나면 자동 해제 */
    var future = M.isMcFuture(sel);
    /* 1225-96: 지난 날짜(어제 이전)는 말씀은 눌러서 읽을 수 있지만 완료 체크/해제는 잠금 */
    var past = M.isMcPast(sel);
    var pastTag = '<span class="mc-lock-tag mc-past-lock-tag">🔒 지난 날짜 · 읽기만 · 체크 잠김</span>';
    var mcBtns = refs ? refs.map(function (r, i) {
      var info = M.mcheyneSlotInfo(me.key, sel, i);
      var rLabel = M.refLabel(r);
      var mainOnclick = past ? ("TG.bible.openFromMcheyne('" + sel + "'," + i + ')') : ('TG.missions.mcToggle(' + i + ')');
      var rowTag = future ? '<span class="mc-lock-tag">내일(00:00 이후)부터 체크</span>'
        : (past ? pastTag + (info.late ? ' <span class="late-badge">지각</span>' : '') : (info.late ? '<span class="late-badge">지각</span>' : ''));
      var aria = future ? '미래 날짜 · 체크 잠김' : (past ? rLabel + ' 말씀 읽기 (지난 날짜 · 완료 체크 잠김)' : (st[i] ? '읽음 해제' : '읽음 체크'));
      return '<div class="mc-read mc-read-row' + (st[i] ? ' done' : '') + (info.late ? ' late' : '') + (future ? ' locked' : '') + (past ? ' past-locked' : '') + '" data-idx="' + i + '">' +
        '<button type="button" class="mc-chk-btn mc-row-toggle' + (future ? ' locked' : '') + (past ? ' past-read' : '') + '" id="mcChk' + i + '" data-idx="' + i + '"' + (future ? ' disabled aria-disabled="true"' : '') + ' onclick="' + mainOnclick + '" aria-label="' + C.esc(aria) + '">' +
          '<span class="mc-chk">' + (future ? '🔒' : (st[i] ? '✓' : (i + 1))) + '</span>' +
          '<span class="mc-row-txt"><span class="mc-full">' + C.esc(rLabel) + '</span>' + rowTag + '</span>' +
        '</button>' +
        '<button type="button" class="mc-read-btn mc-open" id="mcOpen' + i + '" data-idx="' + i + '" onclick="event.stopPropagation();TG.bible.openFromMcheyne(\'' + sel + '\',' + i + ')" title="' + C.esc(rLabel) + ' 개역한글 말씀 보기" aria-label="' + C.esc(rLabel) + ' 말씀 보기"><span aria-hidden="true">📖</span> 말씀</button></div>';
    }).join('') : '<div class="empty">' + (sel.slice(5) === '02-29'
      ? '2월 29일은 맥체인 365일 읽기표에 없는 날입니다.'
      : '이 날짜는 맥체인 읽기표(매년 1월 1일~12월 31일)에 없는 날입니다.') + '</div>';
    /* 1225-68: 「오늘의 성경」 카드 — 맥체인 1번 본문(1 역대하 33장) 바로 위에 동일한 행 카드 형식 · 에메랄드 계열로 구분.
       읽기표 범위(2026-12-28 ~ 2027-08-02) 밖의 날짜는 카드를 표시하지 않는다. */
    var tbHtml = '';
    if (tbItem) {
      var tbLabel = tbItem.label || (tbItem.bookName + ' ' + tbItem.chapter + '장');
      var tbBadge = (future ? '🔒 ' : (tbDone ? '✓ ' : '')) + '오늘의 성경';
      var tbTag = future ? '<span class="mc-lock-tag">내일(00:00 이후)부터 체크</span>'
        : (past ? pastTag + (tbInfo && tbInfo.late ? ' <span class="late-badge">지각</span>' : '') : (tbInfo && tbInfo.late ? '<span class="late-badge">지각</span>' : ''));
      var tbOnclick = past ? ("TG.bible.openTodayBible('" + sel + "')") : ("TG.missions.toggleTodayBible('" + sel + "')");
      var tbAria = future ? '미래 날짜 · 체크 잠김' : (past ? tbLabel + ' 말씀 읽기 (지난 날짜 · 완료 체크 잠김)' : (tbDone ? '오늘의 성경 읽음 해제' : '오늘의 성경 읽음 체크'));
      tbHtml = '<div class="mc-read mc-today-bible' + (tbDone ? ' done' : '') + (tbInfo && tbInfo.late ? ' late' : '') + (future ? ' mc-tb-locked' : '') + (past ? ' mc-tb-past' : '') + '" id="mcTodayBibleRow" data-ymd="' + sel + '" data-book="' + tbItem.bookNum + '" data-ch="' + tbItem.chapter + '">' +
        '<button type="button" class="mc-chk-btn mc-tb-toggle' + (future ? ' locked' : '') + (past ? ' past-read' : '') + '" id="mcTodayBibleChk"' + (future ? ' disabled aria-disabled="true"' : '') + ' onclick="' + tbOnclick + '" aria-label="' + C.esc(tbAria) + '">' +
          '<span class="mc-chk mc-tb-badge">' + C.esc(tbBadge) + '</span>' +
          '<span class="mc-row-txt"><span class="mc-full">' + C.esc(tbLabel) + '</span>' + tbTag + '</span>' +
        '</button>' +
        '<button type="button" class="mc-read-btn mc-open" id="mcTodayBibleOpen" onclick="event.stopPropagation();TG.bible.openTodayBible(\'' + sel + '\')" title="' + C.esc(tbLabel) + ' 개역한글 말씀 보기" aria-label="' + C.esc(tbLabel) + ' 말씀 보기"><span aria-hidden="true">📖</span> 말씀</button></div>';
    }
    var allRead = !!(refs && st[0] && st[1] && st[2] && st[3] && (!tbItem || tbDone));
    var allBtn = refs ? '<div class="mc-all-row">' +
      (future
        ? '<button type="button" class="btn ghost small mc-all-btn locked" id="mcCheckAllBtn" disabled aria-disabled="true">🔒 전체 체크 잠김</button><span class="muted small">' + C.esc(M.MC_FUTURE_MSG) + '</span></div>'
        : (past
          ? '<button type="button" class="btn ghost small mc-all-btn locked" id="mcCheckAllBtn" disabled aria-disabled="true">🔒 전체 체크 잠김</button><span class="muted small" id="mcAllNote">' + C.esc(M.MC_PAST_MSG) + '</span></div>'
          : '<button type="button" class="btn ghost small mc-all-btn' + (allRead ? ' done' : '') + '" id="mcCheckAllBtn" onclick="TG.missions.mcSetAll(' + (allRead ? 'false' : 'true') + ')">' + (allRead ? '↺ 전체 해제' : '✓ 전체 체크') + '</button>' +
            '<span class="muted small" id="mcAllNote">' + (allRead ? reqN + '본문 모두 읽음' : reqN + '본문 한 번에 읽음 처리') + '</span></div>')) : '';
    if (!M.mcMonth) M.mcMonth = sel.slice(0, 7);
    var calHtml = M.mcCalOpen ? M.calHtml(me.key, sel, M.mcMonth) : '';
    /* 1225-96: 지난 날짜는 조작 잠금 — 말씀 읽기만 가능 */
    var lateNote = past ? '<div class="mc-late-note" id="mcLateNote">🔒 지난 날짜입니다 · 말씀은 눌러서 읽을 수 있지만 완료 체크는 잠겨 있어요 (그날에만 체크할 수 있어요)</div>' : '';
    var futureNote = future ? '<div class="mc-future-note" id="mcFutureNote">🔒 아직 오지 않은 날짜입니다 · <b>' + C.esc(M.MC_FUTURE_MSG) + '</b> (그 전에는 읽기만 됩니다)</div>' : '';
    return M.mqOfflineNoteHtml() + '<div class="date-nav">' +
      '<button type="button" class="btn ghost small" id="mcPrev" aria-label="이전 날" onclick="TG.missions.mcStep(-1)">◀</button>' +
      '<input class="input date-input" id="mcDateInput" type="date" value="' + sel + '" onchange="TG.missions.setMcDate(this.value)">' +
      '<button type="button" class="btn ghost small" id="mcNext" aria-label="다음 날" onclick="TG.missions.mcStep(1)">▶</button>' +
      '<button type="button" class="btn ghost small" id="mcToday" onclick="TG.missions.setMcDate(TG.today())">오늘</button>' +
      '</div>' +
      '<div class="mc-date-label">' + C.fmtDay(sel) + '</div>' +
      M.donutHtml(me.key, sel) +
      lateNote +
      futureNote +
      allBtn +
      '<div class="mc-reads">' + tbHtml + mcBtns + '</div>' +
      '<div class="bar" style="margin:10px 0 4px"><div class="bar-fill" style="width:' + Math.round(cnt / reqN * 100) + '%"></div></div>' +
      '<div class="foot-note">이 날 <b>' + cnt + '/' + reqN + '</b> 본문 · ' + C.esc(selYear) + '년 전체 진도 <b>' + prog.done + '일</b> / 365일 (' + prog.pct + '%) · 읽은 본문 ' + prog.readings + '/1460</div>' +
      '<div class="btn-row"><button type="button" class="btn ghost small" id="mcCalBtn" onclick="TG.missions.toggleCal()">📅 월별 달력 ' + (M.mcCalOpen ? '접기' : '보기') + '</button>' +
      '<button type="button" class="btn ghost small" id="mcBibleAllBtn" onclick="TG.bible.openAll()">📚 전체성경</button></div>' +
      calHtml;
  };

  /* 기도 — 기록 1건의 실제 기도 시간(초) · 1225-87: elapsedSec → sec → 600(레거시 호환) */
  M.prayerRecSec = function (r) {
    if (!r || typeof r !== 'object') return TIMER_SEC;
    var v = Number(r.elapsedSec) || Number(r.sec) || TIMER_SEC;
    if (!isFinite(v) || v < 0) v = TIMER_SEC;
    return Math.round(v);
  };
  /* 기도 — 초 누적 시간을 읽기 좋게 (1시간 23분 · 12분 30초 · 15분 · 45초) */
  M.fmtPrayerDuration = function (totalSec) {
    var sec = Math.max(0, Math.floor(Number(totalSec) || 0));
    if (sec <= 0) return '0분';
    var h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
    if (h > 0) return h + '시간' + (m ? ' ' + m + '분' : (s ? ' ' + s + '초' : ''));
    if (m > 0) return m + '분' + (s ? ' ' + s + '초' : '');
    return s + '초';
  };
  /* 기도 10분 — 올해 누적: 인정 일수(count) + 완료 기록(records) + 모든 기록의 실제 기도 시간 합(totalSec · 1225-87) */
  M.prayerYearStats = function (ukey, year) {
    var p = (C.data.together_mission_prayer || {})[ukey] || {};
    var count = 0, records = 0, totalSec = 0;
    for (var d in p) {
      if (!d || String(d).slice(0, 4) !== String(year)) continue;
      var day = p[d] || {}, dayN = 0;
      for (var k in day) {
        if (!day[k]) continue;
        if (!M.prayerRecDone(day[k])) continue;   // 1225-102: 진행 중·10분 미만 기록은 인정 횟수·합계에서 제외
        dayN++;
        totalSec += M.prayerRecSec(day[k]);
      }
      if (dayN > 0) { count++; records += dayN; }
    }
    return { year: String(year), count: count, records: records, totalSec: totalSec, minutes: Math.floor(totalSec / 60) };
  };
  /* 연간 누적 + 지금 이어서 기도 중인 시간(아직 동기화되지 않은 30초 이내분)까지 실시간 반영 */
  M.prayerYearStatsLive = function (me) {
    var ys = M.prayerYearStats(me.key, C.today().slice(0, 4));
    try {
      var s = M.prState();
      if (s.recKey && s.date === C.today()) {
        var rec = (((C.data.together_mission_prayer || {})[me.key] || {})[s.date] || {})[s.recKey];
        if (rec && M.prayerRecDone(rec)) {
          var live = Math.floor(M.prElapsedMs() / 1000);
          var stored = M.prayerRecSec(rec);
          if (live > stored && live >= TIMER_SEC) { ys.totalSec += (live - stored); ys.minutes = Math.floor(ys.totalSec / 60); }
        }
      }
    } catch (e) {}
    return ys;
  };
  /* 그 날 기도 기록 중 가장 먼저 완료한 기록의 키 — 나머지는 '추가(인정 1회)' 안내 */
  M.prayerFirstKey = function (ukey, date) {
    var day = ((C.data.together_mission_prayer || {})[ukey] || {})[date] || {};
    var best = '', bt = Infinity;
    for (var k in day) {
      if (!day[k] || !M.prayerRecDone(day[k])) continue;
      var t = (day[k] && day[k].completedAt) || 0;
      if (!best || t < bt || (t === bt && k < best)) { best = k; bt = t; }
    }
    return best;
  };
  M.fmtPrayerTotal = function (count) {
    var mins = (Number(count) || 0) * 10;
    if (mins <= 0) return '0분';
    var h = Math.floor(mins / 60), m = mins % 60;
    if (h > 0) return h + '시간' + (m ? ' ' + m + '분' : '');
    return m + '분';
  };

  /* ---------------- 1225-89: 나의 기도 제목 체크리스트 (together_meta/prayer_titles/<me.key>/<id> · 본인 것만 · 항목 단위 쓰기) ---------------- */
  M.prayerTitlePath = function (ukey, id) { return 'together_meta/prayer_titles/' + ukey + (id ? '/' + id : ''); };
  M.prayerTitlesOpenKey = function (ukey) { return 'together_prayerTitlesOpen_' + (ukey || (C.auth.me() ? C.auth.me().key : '')); };
  /* 내 기도 제목만 읽어 순서(o)·생성시각(c) 순으로 돌려준다 (남의 제목은 읽지도 않는다) */
  M.prayerTitles = function (ukey) {
    var col = (((C.data.together_meta || {}).prayer_titles || {})[ukey]) || {};
    var list = [];
    for (var id in col) {
      if (!Object.prototype.hasOwnProperty.call(col, id)) continue;
      var it = col[id]; if (!it || typeof it !== 'object') continue;
      list.push({ id: id, t: String(it.t == null ? '' : it.t), d: !!it.d, c: Number(it.c) || 0, dAt: it.dAt == null ? null : Number(it.dAt), o: Number(it.o) || 0 });
    }
    list.sort(function (a, b) { return (a.o - b.o) || (a.c - b.c) || a.id.localeCompare(b.id); });
    return list;
  };
  M.prayerTitlesOpen = function (ukey) {
    var v = C.lsGet(M.prayerTitlesOpenKey(ukey), null);
    return v === null ? true : !!v;   // 기본은 펼침
  };
  M.newPrayerTitleId = function () {
    M._ptSeq = (M._ptSeq || 0) + 1;
    return 'pt' + Date.now().toString(36) + M._ptSeq.toString(36) + Math.random().toString(36).slice(2, 5);
  };
  M.prayerTitleDoneCount = function (items) {
    var n = 0; (items || []).forEach(function (it) { if (it && it.d) n++; }); return n;
  };
  /* ---------------- 1225-108: 전체선택 / 전체해제 · 자정 넘김 자동 리셋 ----------------
     · 체크 상태는 d(boolean)와 dAt(체크 시각 ms). 체크한 그 날(dAt 의 한국 시간 날짜 YYYY-MM-DD)까지만 체크로 인정하고
       해가 바뀌면(자정 넘김·다음 날) 어제 체크된 본인 항목을 자동으로 전체해제한다.
     · 쓰기는 항상 본인 트리(together_meta/prayer_titles/<me.key>) 아래 평탄 multi-path 키(<id>/d, <id>/dAt)만 PATCH — t·o·c·남의 제목 불변.
     · 오프라인이거나 네트워크 오류면 core.js 의 1225-103 대기 큐(together_mission_pending_<me.key>)를 타고 연결되면 전송된다. */
  M.KST_OFFSET_MS = 9 * 3600 * 1000;
  /* dAt(ms) → 한국 시간 날짜 YYYY-MM-DD (값이 없거나 잘못됐으면 '') */
  M.prayerCheckedYmdKst = function (ts) {
    var n = Number(ts);
    if (!isFinite(n) || n <= 0) return '';
    var d = new Date(n + M.KST_OFFSET_MS);
    var y = d.getUTCFullYear(), m = d.getUTCMonth() + 1, da = d.getUTCDate();
    if (!isFinite(y) || !isFinite(m) || !isFinite(da)) return '';
    return y + '-' + (m < 10 ? '0' : '') + m + '-' + (da < 10 ? '0' : '') + da;
  };
  /* 어제(또는 그 이전) 체크된 항목 id 목록 — d===true 이면서 dAt 날짜가 today 보다 이전이거나 레거시(dAt 없음/무효) */
  M.stalePrayerTitleIds = function (items, todayStr) {
    var today = C.isYmd(todayStr) ? todayStr : C.today();
    var out = [];
    (items || []).forEach(function (it) {
      if (!it || !it.d) return;
      var day = M.prayerCheckedYmdKst(it.dAt);
      if (!day || day < today) out.push(it.id);
    });
    return out;
  };
  M.prayerBulkState = function (items) {
    items = items || [];
    var done = M.prayerTitleDoneCount(items);
    return { total: items.length, done: done, canAll: items.length > 0 && done < items.length, canNone: done > 0, show: items.length > 0 };
  };
  /* 전체선택 / 전체해제 버튼 — 항목이 0개면 숨김, 이미 모두 그 상태면 비활성 */
  M.prayerTitlesBulkHtml = function (items) {
    var st = M.prayerBulkState(items);
    return '<div class="prt-bulk" id="prayerTitlesBulk"' + (st.show ? '' : ' hidden') + '>' +
      '<button type="button" class="prt-bulk-btn" id="prayerTitlesAllBtn" onclick="TG.missions.setAllPrayerTitles(true)"' + (st.canAll ? '' : ' disabled') + '>전체선택</button>' +
      '<button type="button" class="prt-bulk-btn" id="prayerTitlesNoneBtn" onclick="TG.missions.setAllPrayerTitles(false)"' + (st.canNone ? '' : ' disabled') + '>전체해제</button>' +
      '</div>';
  };
  /* 상태가 바뀌는 본인 항목만 골라 평탄 multi-path 패치 본문을 만든다 */
  M.prayerBulkPatch = function (items, wantDone, now) {
    var want = !!wantDone;
    var ts = (now != null) ? Number(now) : Date.now();
    var patch = {}, n = 0;
    (items || []).forEach(function (it) {
      if (!it || !it.id) return;
      if (!!it.d === want) return;
      patch[it.id + '/d'] = want;
      patch[it.id + '/dAt'] = want ? ts : null;
      n++;
    });
    return { patch: patch, count: n };
  };
  M.prayerTitlesListHtml = function (items) {
    if (!items || !items.length) return '<div class="prt-empty muted small" id="prayerTitlesEmpty">아직 등록한 기도 제목이 없어요 · 위에서 + 로 추가해 보세요</div>';
    return items.map(function (it) {
      var id = C.esc(it.id);
      return '<div class="prt-row' + (it.d ? ' done' : '') + '" data-id="' + id + '">' +
        '<button type="button" class="prt-drag" data-id="' + id + '" aria-label="기도 제목 순서 변경" title="누르고 위아래로 끌어 순서를 바꿔요">⋮⋮</button>' +
        '<button type="button" class="prt-toggle" data-id="' + id + '" aria-pressed="' + (it.d ? 'true' : 'false') + '" onclick="TG.missions.togglePrayerTitle(\'' + id + '\')">' +
          '<span class="prt-box">' + (it.d ? '☑' : '☐') + '</span>' +
          '<span class="prt-text">' + C.esc(it.t) + '</span>' +
        '</button>' +
        '<button type="button" class="prt-edit-btn" data-id="' + id + '" aria-label="기도 제목 수정" onclick="TG.missions.editPrayerTitle(\'' + id + '\')">✎</button>' +
        '<button type="button" class="prt-del-btn" data-id="' + id + '" aria-label="기도 제목 삭제" onclick="TG.missions.deletePrayerTitle(\'' + id + '\')">✕</button>' +
      '</div>';
    }).join('');
  };
  /* 1225-100: 본인 기도 제목의 o 필드만 평탄 multi-path PATCH로 저장 — t·d·c·dAt·남의 제목은 건드리지 않는다 */
  M.savePrayerTitleOrder = function (ids) {
    var me = C.auth.me(); if (!me || !Array.isArray(ids)) return Promise.resolve(false);
    var col = (((C.data.together_meta || {}).prayer_titles || {})[me.key]) || {};
    var patch = {}, n = 0, seen = {};
    ids.forEach(function (id) {
      if (!id || seen[id] || !Object.prototype.hasOwnProperty.call(col, id)) return;
      var it = col[id]; if (!it || typeof it !== 'object') return;
      seen[id] = 1; n++;
      if (Number(it.o) !== n) patch[id + '/o'] = n;
    });
    Object.keys(col).forEach(function (id) {
      if (seen[id]) return;
      var it = col[id]; if (!it || typeof it !== 'object') return;
      n++;
      if (Number(it.o) !== n) patch[id + '/o'] = n;
    });
    if (!n) return Promise.resolve(false);
    if (!Object.keys(patch).length) return Promise.resolve(true);
    var p = C.db.patch(M.prayerTitlePath(me.key), patch);
    if (p && p.catch) p.catch(function () { M.refreshPrayerTitlesCard(); });
    return p || Promise.resolve(true);
  };
  M.prayerTitlesCountText = function (items) {
    var m = (items || []).length; if (!m) return '';
    return M.prayerTitleDoneCount(items) + '/' + m;
  };
  M.prayerTitlesCardHtml = function (me, items, open) {
    items = items || M.prayerTitles(me.key);
    if (open === undefined) open = M.prayerTitlesOpen(me.key);
    return '<div class="card prt-card' + (open ? '' : ' collapsed') + '" id="prayerTitlesCard">' +
      '<button type="button" class="prt-head" id="prayerTitlesHead" aria-expanded="' + (open ? 'true' : 'false') + '" onclick="TG.missions.togglePrayerTitlesOpen()">' +
        '<span class="prt-head-title">🙏 나의 기도 제목</span>' +
        '<span class="prt-head-right"><span class="prt-count" id="prayerTitlesCount">' + C.esc(M.prayerTitlesCountText(items)) + '</span><span class="prt-arrow" id="prayerTitlesArrow">' + (open ? '▴' : '▾') + '</span></span>' +
      '</button>' +
      '<div class="prt-body" id="prayerTitlesBody">' +
        M.prayerTitlesBulkHtml(items) +
        '<div class="prt-hint" id="prayerTitlesHint"' + (items.length >= 2 ? '' : ' hidden') + '>⋮⋮ 손잡이를 누르고 위아래로 끌어 순서를 바꿀 수 있어요</div>' +
        '<div class="prt-list" id="prayerTitlesList">' + M.prayerTitlesListHtml(items) + '</div>' +
        '<div class="prt-add-row">' +
          '<input class="input prt-add-input" id="prayerTitleInput" type="text" maxlength="400" autocomplete="off" placeholder="+ 기도 제목 추가 (Enter)" onkeydown="TG.missions.onPrayerTitleKey(event)">' +
          '<button type="button" class="btn ghost small prt-add-btn" id="prayerTitleAddBtn" aria-label="기도 제목 추가" onclick="TG.missions.addPrayerTitles()">＋</button>' +
        '</div>' +
      '</div>' +
    '</div>';
  };
  M.refreshPrayerTitlesCountDom = function (items) {
    items = items || M.prayerTitles(C.auth.me() ? C.auth.me().key : '');
    var cnt = C.$('prayerTitlesCount');
    if (cnt) cnt.textContent = M.prayerTitlesCountText(items);
  };
  /* 1225-108: 전체선택/전체해제 버튼 상태만 갱신 (숨김·비활성) — 체크 토글 뒤 카드 전체를 다시 그리지 않기 위함 */
  M.refreshPrayerTitlesButtonDom = function (items) {
    var me = (C.auth && C.auth.me) ? C.auth.me() : null;
    items = items || M.prayerTitles(me ? me.key : '');
    var bulk = C.$('prayerTitlesBulk');
    if (!bulk) return;
    var st = M.prayerBulkState(items);
    bulk.hidden = !st.show;
    var bAll = C.$('prayerTitlesAllBtn'), bNone = C.$('prayerTitlesNoneBtn');
    if (bAll) bAll.disabled = !st.canAll;
    if (bNone) bNone.disabled = !st.canNone;
  };
  /* 목록과 진행 n/m 만 다시 그린다 (추가 입력칸은 건드리지 않아 포커스 유지) */
  M.refreshPrayerTitlesCard = function () {
    var me = C.auth.me(); if (!me) return;
    var items = M.prayerTitles(me.key);
    var list = C.$('prayerTitlesList');
    if (list) list.innerHTML = M.prayerTitlesListHtml(items);
    var hint = C.$('prayerTitlesHint'); if (hint) hint.hidden = items.length < 2;
    M.refreshPrayerTitlesButtonDom(items);
    M.refreshPrayerTitlesCountDom(items);
  };
  /* 1225-108: 전체선택(true)/전체해제(false) — 상태가 바뀌는 항목만 평탄 multi-path PATCH · 바뀔 항목 0이면 요청 0건 */
  M.setAllPrayerTitles = function (wantDone) {
    var me = (C.auth && C.auth.me) ? C.auth.me() : null;
    if (!me) return Promise.resolve(false);
    var items = M.prayerTitles(me.key);
    if (!items.length) return Promise.resolve(false);
    var r = M.prayerBulkPatch(items, !!wantDone, Date.now());
    if (!r.count) return Promise.resolve(false);
    var p;
    try { p = C.db.patch(M.prayerTitlePath(me.key), r.patch); }
    catch (e) { return Promise.resolve(false); }
    /* 시트 전체를 다시 그리지 않고 카드(목록·카운트·버튼 상태)만 갱신 — 타이머·입력칸 포커스 유지 */
    M.refreshPrayerTitlesCard();
    if (p && p.catch) p.catch(function () { M.refreshPrayerTitlesCard(); });
    return Promise.resolve(p).then(function () { M.refreshPrayerTitlesCard(); return true; }, function () { M.refreshPrayerTitlesCard(); return false; });
  };
  /* 1225-108: 자정 넘김 자동 전체해제 — 어제(또는 레거시) 체크된 본인 항목만 { <id>/d:false, <id>/dAt:null } 평탄 PATCH.
     리셋할 항목이 0개면 DB 쓰기 0건. 오프라인·네트워크 오류이면 1225-103 대기 큐에 쌓여 연결 시 자동 전송된다. */
  M._ptResetBusy = false;
  M.resetStalePrayerTitles = function (ukey, todayStr) {
    var me = (C.auth && C.auth.me) ? C.auth.me() : null;
    if (!me) return Promise.resolve({ changed: 0 });
    var key = ukey || me.key;
    if (key !== me.key) return Promise.resolve({ changed: 0 });   /* 본인 것만 */
    var today = C.isYmd(todayStr) ? todayStr : C.today();
    var items = M.prayerTitles(key);
    var stale = M.stalePrayerTitleIds(items, today);
    if (!stale.length) return Promise.resolve({ changed: 0 });
    if (M._ptResetBusy) return Promise.resolve({ changed: 0, busy: true });
    var patch = {};
    stale.forEach(function (id) { patch[id + '/d'] = false; patch[id + '/dAt'] = null; });
    M._ptResetBusy = true;
    var p;
    try { p = C.db.patch(M.prayerTitlePath(key), patch); }
    catch (e) { M._ptResetBusy = false; return Promise.resolve({ changed: 0 }); }
    try { M.refreshPrayerTitlesCard(); } catch (e1) {}
    return Promise.resolve(p).then(function () {
      M._ptResetBusy = false;
      try { M.refreshPrayerTitlesCard(); } catch (e2) {}
      return { changed: stale.length };
    }, function () {
      M._ptResetBusy = false;
      try { M.refreshPrayerTitlesCard(); } catch (e3) {}
      return { changed: 0 };
    });
  };
  /* 날짜가 바뀔 때 한 번만 자동 리셋 (같은 날 중복 실행 방지) — prTick·15초 타이머·포그라운드에서 호출 */
  M._ptDaySeen = '';
  M.ptDayTick = function (force) {
    var me = (C.auth && C.auth.me) ? C.auth.me() : null;
    if (!me) return Promise.resolve({ changed: 0 });
    var today = C.today();
    var key = me.key + '|' + today;
    if (!force && M._ptDaySeen === key) return Promise.resolve({ changed: 0 });
    M._ptDaySeen = key;
    return M.resetStalePrayerTitles(me.key, today);
  };
  M.togglePrayerTitlesOpen = function () {
    var me = C.auth.me(); if (!me) return;
    var next = !M.prayerTitlesOpen(me.key);
    C.lsSet(M.prayerTitlesOpenKey(me.key), next);
    var card = C.$('prayerTitlesCard');
    if (card) card.classList.toggle('collapsed', !next);
    var head = C.$('prayerTitlesHead'); if (head) head.setAttribute('aria-expanded', next ? 'true' : 'false');
    var arrow = C.$('prayerTitlesArrow'); if (arrow) arrow.textContent = next ? '▴' : '▾';
  };
  M.onPrayerTitleKey = function (ev) {
    ev = ev || window.event;
    if (ev && ev.key === 'Enter') { if (ev.preventDefault) ev.preventDefault(); M.addPrayerTitles(); }
  };
  /* 추가: 쉼표(,)로 구분해 여러 개 한번에 · 항목마다 t(최대 80자)·d·c·dAt·o 만 담아 항목 단위 PUT */
  M.addPrayerTitles = function () {
    var me = C.auth.me(); if (!me) return Promise.resolve(false);
    var input = C.$('prayerTitleInput'); if (!input) return Promise.resolve(false);
    var parts = String(input.value || '').split(',').map(function (s) { return s.trim(); }).filter(function (s) { return !!s; });
    if (!parts.length) { input.value = ''; try { input.focus(); } catch (e0) {} return Promise.resolve(false); }
    var items = M.prayerTitles(me.key);
    var maxO = 0; items.forEach(function (it) { if (it.o > maxO) maxO = it.o; });
    var now = Date.now();
    var tasks = [];
    parts.forEach(function (t, i) {
      t = t.slice(0, 80);
      var id = M.newPrayerTitleId();
      var obj = { t: t, d: false, c: now + i, dAt: null, o: maxO + 1 + i };
      var p = C.db.set(M.prayerTitlePath(me.key, id), obj);
      if (p && p.catch) p.catch(function () { return null; });
      tasks.push(p);
    });
    input.value = '';
    M.refreshPrayerTitlesCard();
    try { input.focus(); } catch (e1) {}
    return Promise.all(tasks).then(function () { M.refreshPrayerTitlesCard(); return true; }, function () { M.refreshPrayerTitlesCard(); return false; });
  };
  /* 체크/해제: 그 항목의 d·dAt만 평탄 PATCH */
  M.togglePrayerTitle = function (id) {
    var me = C.auth.me(); if (!me || !id) return;
    var item = ((((C.data.together_meta || {}).prayer_titles || {})[me.key] || {})[id]);
    if (!item) return;
    var next = !item.d;
    var payload = { d: next, dAt: next ? Date.now() : null };
    var p = C.db.patch(M.prayerTitlePath(me.key, id), payload);
    var card = C.$('prayerTitlesCard');
    if (card) {
      var row = card.querySelector('.prt-row[data-id="' + id + '"]');
      if (row) {
        row.classList.toggle('done', next);
        var box = row.querySelector('.prt-box'); if (box) box.textContent = next ? '☑' : '☐';
        var btn = row.querySelector('.prt-toggle'); if (btn) btn.setAttribute('aria-pressed', next ? 'true' : 'false');
      }
      M.refreshPrayerTitlesCountDom();
      M.refreshPrayerTitlesButtonDom();
    }
    if (p && p.catch) p.catch(function () { M.refreshPrayerTitlesCard(); });
  };
  /* 인라인 수정: ✎ 또는 500ms 길게 누르기 → 그 자리 input (Enter 저장 · Esc 취소 · blur 저장) */
  M.editPrayerTitle = function (id) {
    var me = C.auth.me(); if (!me || !id) return;
    var card = C.$('prayerTitlesCard'); if (!card) return;
    if (card._prtEditing) return;
    var row = card.querySelector('.prt-row[data-id="' + id + '"]'); if (!row) return;
    var item = ((((C.data.together_meta || {}).prayer_titles || {})[me.key] || {})[id]);
    if (!item) return;
    var cur = String(item.t == null ? '' : item.t);
    card._prtEditing = id;
    row.innerHTML = '<div class="prt-edit-wrap"><input class="input prt-edit-input" id="prayerTitleEditInput" type="text" maxlength="80" autocomplete="off" value="' + C.esc(cur) + '"></div>';
    var inp = row.querySelector('.prt-edit-input'); if (!inp) { card._prtEditing = ''; return; }
    var finished = false;
    var finish = function (save) {
      if (finished) return; finished = true;
      card._prtEditing = '';
      var val = String(inp.value == null ? '' : inp.value).trim().slice(0, 80);
      if (save && val && val !== cur) {
        /* 1225-97: 기도 제목 수정은 인앱 확인 팝업(취소/수정) 1회 뒤에만 저장 */
        C.confirmBox('기도 제목을 수정할까요? 「' + cur + '」 → 「' + val + '」', function () {
          var p = C.db.patch(M.prayerTitlePath(me.key, id), { t: val });
          if (p && p.catch) p.catch(function () { M.refreshPrayerTitlesCard(); });
          M.refreshPrayerTitlesCard();
          try { C.toast('기도 제목을 수정했습니다.', 'success'); } catch (e) {}
        }, { title: '기도 제목 수정', ok: '수정' });
      }
      M.refreshPrayerTitlesCard();
    };
    inp.addEventListener('keydown', function (ev) {
      if (ev.key === 'Enter') { if (ev.preventDefault) ev.preventDefault(); finish(true); }
      else if (ev.key === 'Escape' || ev.key === 'Esc') { if (ev.preventDefault) ev.preventDefault(); finish(false); }
    });
    inp.addEventListener('blur', function () { finish(true); });
    try { inp.focus(); if (inp.select) inp.select(); } catch (e1) {}
  };
  /* 삭제: 실수 방지를 위해 confirmBox 한번 확인 뒤 항목 단위 DELETE */
  M.deletePrayerTitle = function (id) {
    var me = C.auth.me(); if (!me || !id) return;
    var item = ((((C.data.together_meta || {}).prayer_titles || {})[me.key] || {})[id]);
    if (!item) return;
    var title = String(item.t == null ? '' : item.t);
    C.confirmBox('이 기도 제목을 삭제할까요?' + (title ? ' 「' + title + '」' : ''), function () {
      var p = C.db.del(M.prayerTitlePath(me.key, id));
      if (p && p.catch) p.catch(function () { M.refreshPrayerTitlesCard(); });
      M.refreshPrayerTitlesCard();
      try { C.toast('기도 제목을 삭제했습니다.', 'info'); } catch (e) {}
    }, { title: '기도 제목 삭제', ok: '삭제' });
  };
  /* 500ms 길게 누르기 → 인라인 수정 (짧은 탭은 체크 토글) · 목록은 innerHTML만 교체되므로 card에 위임 */
  M.PRT_DRAG_THRESHOLD = 6;
  M.prBindPrayerTitles = function () {
    var card = C.$('prayerTitlesCard'); if (!card || card._prtBound) return;
    card._prtBound = true;
    var pressTimer = null, pressId = '', longFired = false;
    var cancel = function () { if (pressTimer) { clearTimeout(pressTimer); pressTimer = null; } };
    card.addEventListener('pointerdown', function (ev) {
      var t = ev.target && ev.target.closest ? ev.target.closest('.prt-toggle') : null;
      if (!t) return;
      pressId = t.getAttribute('data-id') || '';
      longFired = false;
      cancel();
      pressTimer = setTimeout(function () {
        pressTimer = null;
        longFired = true;
        if (pressId) M.editPrayerTitle(pressId);
      }, 500);
    });
    card.addEventListener('pointerup', cancel);
    card.addEventListener('pointercancel', cancel);
    card.addEventListener('pointerleave', cancel);
    card.addEventListener('click', function (ev) {
      if (!longFired) return;
      longFired = false;
      /* 길게 누르기 뒤 따라오는 탭은 체크 토글만 막는다 — 헤더 등 다른 버튼 클릭은 그대로 통과 */
      var t = ev.target && ev.target.closest ? ev.target.closest('.prt-toggle') : null;
      if (!t) return;
      if (ev.preventDefault) ev.preventDefault();
      if (ev.stopPropagation) ev.stopPropagation();
    }, true);

    /* 1225-100: ⋮⋮ 손잡이를 누르고 위아래로 끌어 기도 제목 순서 변경 (Pointer Events · 6px threshold)
       - 손잡이에만 touch-action: none → 시트 스크롤·체크 토글·500ms 길게 누르기 수정·✎·✕ 와 충돌하지 않는다
       - 끌고 있는 행은 fixed로 띄우고 같은 자리 높이의 자리 표시(.prt-ph)가 움직이며 순서를 보여 준다
       - 놓을 때 바뀐 순서의 o 값만 평탄 multi-path PATCH 저장 (시트 전체를 다시 그리지 않아 타이머·입력 포커스 보호) */
    var drag = null;
    var listOf = function () { return C.$('prayerTitlesList'); };
    var rowIds = function () {
      var list = listOf(); if (!list) return [];
      return Array.prototype.slice.call(list.querySelectorAll('.prt-row')).map(function (r) { return r.getAttribute('data-id') || ''; }).filter(Boolean);
    };
    var resetVisual = function (d) {
      try { if (d.ph && d.ph.parentNode) d.ph.parentNode.removeChild(d.ph); } catch (e) {}
      if (d.row) {
        d.row.classList.remove('prt-row-drag');
        if (d.prevStyle) d.row.setAttribute('style', d.prevStyle); else d.row.removeAttribute('style');
      }
      card.classList.remove('prt-dragging');
      try { if (document.body) document.body.classList.remove('prt-drag-body'); } catch (e) {}
    };
    var applyOrder = function (ids) {
      var list = listOf(); if (!list) return;
      var map = {};
      Array.prototype.slice.call(list.querySelectorAll('.prt-row')).forEach(function (r) { map[r.getAttribute('data-id')] = r; });
      ids.forEach(function (id) { if (map[id]) list.appendChild(map[id]); });
    };
    var moveGhost = function (d, clientY) {
      d.top = d.rect.top + (clientY - d.startY);
      d.row.style.top = d.top + 'px';
      var centerY = d.top + d.rect.height / 2;
      var list = listOf(); if (!list || !d.ph) return;
      var others = Array.prototype.slice.call(list.querySelectorAll('.prt-row')).filter(function (r) { return r !== d.row; });
      var before = null;
      for (var i = 0; i < others.length; i++) {
        var rr = others[i].getBoundingClientRect();
        if (rr.height <= 0) continue;
        if (centerY < rr.top + rr.height / 2) { before = others[i]; break; }
      }
      if (before) {
        if (d.ph.nextSibling !== before) list.insertBefore(d.ph, before);
      } else if (list.lastElementChild !== d.ph) {
        list.appendChild(d.ph);
      }
    };
    var onMove = function (ev) {
      if (!drag) return;
      if (drag.pointerId != null && ev.pointerId != null && ev.pointerId !== drag.pointerId) return;
      var cy = Number(ev.clientY); if (!isFinite(cy)) cy = drag.startY;
      var cx = Number(ev.clientX); if (!isFinite(cx)) cx = drag.startX;
      if (!drag.active) {
        if (Math.abs(cy - drag.startY) < M.PRT_DRAG_THRESHOLD && Math.abs(cx - drag.startX) < M.PRT_DRAG_THRESHOLD) return;
        var row = drag.row, list = listOf(); if (!row || !list) return;
        var rect = row.getBoundingClientRect();
        if (!rect || !rect.height) rect = { top: row.offsetTop || 0, left: 0, width: list.clientWidth || 0, height: 40 };
        drag.rect = { top: rect.top, left: rect.left, width: rect.width, height: rect.height };
        var ph = document.createElement('div');
        ph.className = 'prt-ph';
        ph.style.height = Math.max(1, Math.round(rect.height)) + 'px';
        list.insertBefore(ph, row);
        drag.ph = ph;
        drag.prevStyle = row.getAttribute('style') || '';
        row.classList.add('prt-row-drag');
        row.style.position = 'fixed';
        row.style.left = rect.left + 'px';
        row.style.top = rect.top + 'px';
        row.style.width = rect.width + 'px';
        row.style.height = rect.height + 'px';
        row.style.zIndex = '60';
        row.style.pointerEvents = 'none';
        row.style.margin = '0';
        row.style.boxSizing = 'border-box';
        card.classList.add('prt-dragging');
        try { if (document.body) document.body.classList.add('prt-drag-body'); } catch (e) {}
        drag.active = true;
      }
      if (ev.cancelable && ev.preventDefault) ev.preventDefault();
      moveGhost(drag, cy);
    };
    var finish = function (ev, cancelled) {
      if (!drag) return;
      var d = drag;
      if (ev && d.pointerId != null && ev.pointerId != null && ev.pointerId !== d.pointerId) return;
      drag = null;
      try {
        window.removeEventListener('pointermove', onMove, true);
        window.removeEventListener('pointerup', onUp, true);
        window.removeEventListener('pointercancel', onCancel, true);
        window.removeEventListener('keydown', onKey, true);
      } catch (e) {}
      try { if (d.handle && d.handle.releasePointerCapture && d.pointerId != null) d.handle.releasePointerCapture(d.pointerId); } catch (e) {}
      if (!d.active) return;   /* 6px 미만 짧은 탭은 순서 변경 없음 */
      var ids = [];
      var list = listOf();
      if (list && d.ph && d.ph.parentNode === list) {
        Array.prototype.slice.call(list.children).forEach(function (el) {
          if (el === d.ph) { ids.push(d.id); return; }
          if (el === d.row) return;
          if (el.classList && el.classList.contains('prt-row')) ids.push(el.getAttribute('data-id') || '');
        });
      }
      ids = ids.filter(Boolean);
      resetVisual(d);
      if (cancelled || !ids.length) { applyOrder(d.origOrder); return; }
      applyOrder(ids);
      if (ids.join('|') !== d.origOrder.join('|')) {
        M.savePrayerTitleOrder(ids);
        try { C.toast('기도 제목 순서를 저장했습니다.', 'success'); } catch (e) {}
      }
    };
    var onUp = function (ev) { finish(ev, false); };
    var onCancel = function (ev) { finish(ev, true); };
    var onKey = function (ev) {
      if (ev && (ev.key === 'Escape' || ev.key === 'Esc')) {
        if (ev.preventDefault) ev.preventDefault();
        finish(null, true);
      }
    };
    card.addEventListener('pointerdown', function (ev) {
      var handle = ev.target && ev.target.closest ? ev.target.closest('.prt-drag') : null;
      if (!handle) return;
      if (ev.pointerType === 'mouse' && ev.button !== 0) return;
      if (card._prtEditing || drag) return;
      var row = handle.closest('.prt-row'); if (!row) return;
      if (ev.preventDefault) ev.preventDefault();   /* 입력칸 포커스 유지 · 텍스트 선택 방지 */
      drag = {
        id: row.getAttribute('data-id') || '', row: row, handle: handle,
        pointerId: ev.pointerId != null ? ev.pointerId : null,
        startX: Number(ev.clientX) || 0, startY: Number(ev.clientY) || 0,
        active: false, origOrder: rowIds(), rect: null, top: 0, ph: null, prevStyle: ''
      };
      try { if (handle.setPointerCapture && ev.pointerId != null) handle.setPointerCapture(ev.pointerId); } catch (e) {}
      try {
        window.addEventListener('pointermove', onMove, true);
        window.addEventListener('pointerup', onUp, true);
        window.addEventListener('pointercancel', onCancel, true);
        window.addEventListener('keydown', onKey, true);
      } catch (e) {}
    });
  };

  M.sheetPrayerHtml = function (me, today) {
    var prState = M.prState();
    var prSec = Math.floor(M.prElapsedMs() / 1000);
    var prDone = prSec >= TIMER_SEC;
    var myPrayer = (C.data.together_mission_prayer || {})[me.key] || {};
    var todayPr = myPrayer[today] || {};
    var todayKeys = Object.keys(todayPr).filter(function (k) { return !!todayPr[k]; });
    todayKeys.sort(function (a, b) { return (todayPr[a].completedAt || 0) - (todayPr[b].completedAt || 0); });
    var liveTmpKey = prState.cid ? prTempKey(prState.cid) : '';
    var rowIsLive = function (date, k) {
      if (date !== today) return false;
      if (prState.recKey && k === prState.recKey) return true;
      if (!prState.recKey && liveTmpKey && k === liveTmpKey) return true;
      return false;
    };
    var todayDoneKeys = todayKeys.filter(function (k) { return M.prayerRecDone(todayPr[k]); });
    var todayUndoneN = todayKeys.length - todayDoneKeys.length;
    var pendN = Object.keys(M.prQueueGet()).length;
    var recRow = function (date, k, r, showDate) {
      /* 1225-87: 이 기록이 얼마나 기도했는지 — 실행 중인 내 오늘 기록(s.recKey)은 실시간 타이머로 (1225-89: 1800초 상한) */
      var isLive = rowIsLive(date, k);
      var recSec = M.prayerRecSec(r);
      var durSec = (isLive && prSec > recSec) ? Math.min(M.MAX_SEC, prSec) : recSec;
      /* 1225-96: 지난 날짜 기도 기록은 조회만 — 취소 버튼 대신 잠금 표시 */
      var pastRec = M.isMcPast(date);
      /* 1225-102: 진행 중·10분 미만 기록은 완료 배지·성공 횟수에 넣지 않고, 목록에서는 ⏳·회색·「진행 중/미달」로 구분해 보여 준다 */
      if (!M.prayerRecDone(r)) {
        var lowTxt = fmtElapsed(durSec) + ' · ' + ((isLive && prState.running) ? '진행 중' : '미달');
        return '<div class="pr-rec pr-rec-undone' + (pastRec ? ' pr-rec-locked' : '') + '" data-pk="' + C.esc(k) + '" data-date="' + date + '">' +
          '<span class="pr-rec-main">' +
            '<span class="pill undone">' +
              '<span class="pr-rec-chk">⏳</span> ' +
              (showDate ? '<span class="pr-rec-date">' + C.esc(C.fmtShort(date)) + '</span> ' : '') +
              '<span class="pr-rec-hm' + (isLive ? ' pr-live-hm' : '') + '">' + C.esc(lowTxt) + '</span>' +
            '</span>' +
            '<span class="pr-dur pr-dur-undone' + (isLive ? ' pr-live-dur' : '') + '"' + (isLive && !showDate ? ' id="prLiveDur"' : '') + ' data-sec="' + durSec + '">' + C.esc(M.fmtPrayerDuration(durSec)) + '</span>' +
            '<span class="pr-undone-badge">미완료</span>' +
          '</span>' +
          (pastRec
            ? '<span class="pr-lock-tag" title="지난 날짜 기도 기록은 취소할 수 없어요" aria-label="지난 날짜 · 조회만">🔒 지난 날짜</span>'
            : '<button type="button" class="mini-btn danger pr-cancel" data-pk="' + C.esc(k) + '" data-date="' + date + '" onclick="TG.missions.cancelPrayer(\'' + date + '\',\'' + C.esc(k) + '\')">취소</button>') + '</div>';
      }
      var p2 = C.tsFmt(r && r.completedAt || 0);
      var hm = p2 ? p2.slice(11) : '완료';
      var late = M.prayerRecLate(date, r);
      var dup = M.prayerFirstKey(me.key, date) !== k;
      return '<div class="pr-rec' + (dup ? ' dup-day' : '') + (pastRec ? ' pr-rec-locked' : '') + '" data-pk="' + C.esc(k) + '" data-date="' + date + '">' +
        '<span class="pr-rec-main">' +
          '<span class="pill ' + (late ? 'late' : 'ok') + '">' +
            '<span class="pr-rec-chk">✓</span> ' +
            (showDate ? '<span class="pr-rec-date">' + C.esc(C.fmtShort(date)) + '</span> ' : '') +
            '<span class="pr-rec-hm">' + C.esc(hm) + '</span>' +
            (late ? ' <em class="late-inline">지각</em>' : '') +
          '</span>' +
          '<span class="pr-dur' + (isLive ? ' pr-live-dur' : '') + '"' + (isLive && !showDate ? ' id="prLiveDur"' : '') + ' data-sec="' + durSec + '">' + C.esc(M.fmtPrayerDuration(durSec)) + '</span>' +
          (dup ? '<span class="dup-badge dup-day-badge">추가 · 인정 1회</span>' : '') +
        '</span>' +
        (pastRec
          ? '<span class="pr-lock-tag" title="지난 날짜 기도 기록은 취소할 수 없어요" aria-label="지난 날짜 · 조회만">🔒 지난 날짜</span>'
          : '<button type="button" class="mini-btn danger pr-cancel" data-pk="' + C.esc(k) + '" data-date="' + date + '" onclick="TG.missions.cancelPrayer(\'' + date + '\',\'' + C.esc(k) + '\')">취소</button>') + '</div>';
    };
    var todayHtml = todayKeys.length ? todayKeys.map(function (k) { return recRow(today, k, todayPr[k], false); }).join('') : '<div class="pr-empty muted small">아직 없음</div>';
    /* 1225-99: 기도 기록 전체 누적 — 오늘 완료 / 이번 주 완료(맨 위 살짝 구분) / 지난 기록(주별 묶음으로 아래 계속 나열) */
    var mdShort = function (ymd) { return String(ymd || '').slice(5, 7) + '/' + String(ymd || '').slice(8, 10); };
    var groupByDate = function (recs) {
      var groups = [], gmap = {};
      recs.forEach(function (x) {
        var g = gmap[x.date];
        if (!g) { g = gmap[x.date] = { date: x.date, rows: [], totalSec: 0 }; groups.push(g); }
        g.rows.push(x);
        var rs = M.prayerRecSec(x.rec);
        if (x.date === today && rowIsLive(x.date, x.key) && prSec > rs) rs = Math.min(M.MAX_SEC, prSec);
        g.totalSec += rs;
      });
      groups.sort(function (a, b) { return b.date.localeCompare(a.date); });
      return groups;
    };
    var dayGroupsHtml = function (groups) {
      return groups.map(function (g) {
        return '<div class="pr-group" data-date="' + g.date + '">' +
          '<div class="pr-group-head"><span class="pr-group-date">' + C.esc(C.fmtShort(g.date)) + '</span>' +
          '<span class="pr-group-sum">합계 ' + C.esc(M.fmtPrayerDuration(g.totalSec)) + (g.rows.length > 1 ? ' · ' + g.rows.length + '회' : '') + '</span></div>' +
          g.rows.map(function (x) { return recRow(x.date, x.key, x.rec, true); }).join('') +
        '</div>';
      }).join('');
    };
    var wkStart = C.weekStart(today), wkRecs = [];
    C.rangeDays(wkStart, today).forEach(function (d) {
      var day = myPrayer[d] || {};
      Object.keys(day).forEach(function (k) { if (day[k]) wkRecs.push({ date: d, key: k, rec: day[k] }); });
    });
    wkRecs.sort(function (a, b) { return b.date.localeCompare(a.date) || ((b.rec.completedAt || 0) - (a.rec.completedAt || 0)); });
    /* 1225-89: 이번 주 완료는 날짜별로 묶어 — 최신 날짜가 위, 날짜 소제목(12/30 (수)) + 그날 합계 */
    var wkGroups = groupByDate(wkRecs);
    var wkTotalSec = 0;
    wkGroups.forEach(function (g) { wkTotalSec += g.totalSec; });
    var weekHtml = wkGroups.length ? dayGroupsHtml(wkGroups) : '<div class="pr-empty muted small">아직 없음</div>';
    /* 1225-99: 지난 기록 — 이번 주 월요일 이전의 모든 날짜(C.isYmd)를 버리지 않고 주(월~일)별로 묶어 최신 주·최신 날짜부터 계속 나열.
       주가 바뀌면(C.weekStart(today) 자동 갱신) 지난 주가 이 구역 맨 위로 내려온다. 과거 기록은 조회만(🔒) — 잠금·확인 팝업 규칙 불변 */
    var pastWeeks = [], pwMap = {};
    Object.keys(myPrayer).filter(function (d) { return C.isYmd(d) && d < wkStart; }).sort(function (a, b) { return b.localeCompare(a); }).forEach(function (d) {
      var day = myPrayer[d] || {};
      var keys = Object.keys(day).filter(function (k) { return !!day[k]; });
      if (!keys.length) return;
      var wk = C.weekStart(d), pw = pwMap[wk];
      if (!pw) { pw = pwMap[wk] = { wk: wk, recs: [], count: 0, totalSec: 0 }; pastWeeks.push(pw); }
      keys.sort(function (a, b) { return ((day[b].completedAt || 0) - (day[a].completedAt || 0)); }).forEach(function (k) {
        pw.recs.push({ date: d, key: k, rec: day[k] });
        if (M.prayerRecDone(day[k])) pw.count++;
        pw.totalSec += M.prayerRecSec(day[k]);
      });
    });
    pastWeeks.sort(function (a, b) { return b.wk.localeCompare(a.wk); });
    var pastTotalCount = 0, pastTotalSec = 0;
    pastWeeks.forEach(function (pw) { pastTotalCount += pw.count; pastTotalSec += pw.totalSec; });
    var prevWkStart = C.addDays(wkStart, -7);
    var todayYear = String(today).slice(0, 4);
    var pastHtml = pastWeeks.map(function (pw) {
      var ws = pw.wk, we = C.addDays(ws, 6);
      var range = mdShort(ws) + ' ~ ' + mdShort(we);
      var yrPrefix = (pw.wk !== prevWkStart && String(ws).slice(0, 4) !== todayYear) ? String(ws).slice(0, 4) + '. ' : '';
      var tag = pw.wk === prevWkStart ? '<span class="pr-week-tag">지난 주</span> ' : '';
      return '<div class="pr-week" data-week="' + ws + '">' +
        '<div class="pr-week-head"><span class="pr-week-label">' + tag + C.esc(yrPrefix + range) + '</span>' +
        '<span class="pr-week-sum">' + pw.count + '회 · 합계 ' + C.esc(M.fmtPrayerDuration(pw.totalSec)) + '</span></div>' +
        '<div class="pr-week-body">' + dayGroupsHtml(groupByDate(pw.recs)) + '</div>' +
      '</div>';
    }).join('');
    var pastLogHtml = pastWeeks.length
      ? '<div class="prayer-log prayer-log-past" id="prayerPastLog">' +
          '<div class="sub-title pr-head pr-head-past"><span class="pr-head-main"><span class="pr-week-badge pr-badge-past">지난 기록</span> 전체 ' + pastTotalCount + '회 · 합계 ' + C.esc(M.fmtPrayerDuration(pastTotalSec)) + '</span></div>' +
          '<div class="pr-list pr-list-past">' + pastHtml + '</div>' +
        '</div>'
      : '';
    var yr = today.slice(0, 4);
    var ys = M.prayerYearStatsLive(me);
    var wkAccepted = M.acceptedDays('prayer', me.key, wkStart, today);
    var wkUndoneN = 0; wkRecs.forEach(function (x) { if (!M.prayerRecDone(x.rec)) wkUndoneN++; });
    var wkDoneN = wkRecs.length - wkUndoneN;
    var yearCard = '<div class="card prayer-year-card" id="prayerYearCard">' +
      '<div class="prayer-year-top"><span class="prayer-year-title">📅 ' + C.esc(yr) + '년 기도 누적</span><span class="prayer-year-sub">10분 이상 실제 기도 시간 누적 · 하루 1회 인정</span></div>' +
      '<div class="prayer-year-val"><b id="prayerYearCount">' + ys.count + '회</b><span class="prayer-year-dot">·</span><b id="prayerYearTime">' + C.esc(M.fmtPrayerDuration(ys.totalSec)) + '</b></div>' +
      '<div class="muted small" id="prayerYearRecords">기도 완료 기록 ' + ys.records + '건 · 하루에 여러 번 완료해도 인정은 1회</div>' +
      '</div>';
    return '<div class="timer-wrap">' +
      '<div class="timer-caption">오늘 누적 기도 시간</div>' +
      '<div class="timer' + (prDone ? ' done' : '') + '" id="prTimer">' + fmtElapsed(prSec) + '</div>' +
      '<div class="pr-progress" id="prProgress"><div class="pr-progress-fill' + (prDone ? ' done' : '') + '" id="prProgressFill" style="width:' + prPct(prSec).toFixed(1) + '%"></div></div>' +
      '<div class="pr-badges" id="prBadges">' + prBadgeHtml(prSec) + '</div>' +
      '<div class="timer-state" id="prTimerState">' + C.esc(prStateText(prState, prSec)) + '</div>' +
      (pendN ? '<div class="pr-offline-note" id="prayerOfflineNote">📴 오프라인 저장 대기 ' + pendN + '건 · 연결되면 자동 저장돼요</div>' : '') +
      M.mqOfflineNoteHtml() +
      '</div>' +
      '<div class="btn-row timer-btns">' +
      '<button type="button" class="btn primary" id="prStartBtn" onclick="TG.missions.prStart()"' + (prState.running || prSec >= M.MAX_SEC ? ' disabled' : '') + '>' + (prState.running ? '기도 중' : (prSec >= M.MAX_SEC ? '완료' : (prSec > 0 ? '계속' : '시작'))) + '</button>' +
      '<button type="button" class="btn ghost" id="prPauseBtn" onclick="TG.missions.prPause()"' + (!prState.running ? ' disabled' : '') + '>일시정지</button>' +
      '<button type="button" class="btn ghost" id="prResetBtn" onclick="TG.missions.prReset()">초기화</button>' +
      '</div>' +
      M.prayerTitlesCardHtml(me) +
      yearCard +
      '<div class="foot-note">00:00부터 올라가는 스톱워치예요 · 10분(600초)이 되면 완료 기록이 1회 자동 저장되고 타이머는 멈추지 않고 계속 올라가요 · 그만할 때 <b>일시정지</b>를 누르세요 · 10분이 되면 진동으로 1번만 알려 드리고, 계속 기도한 시간도 모두 누적돼요 · 오늘 누적 시간은 하루 동안 이어지고 앱을 끄지 않는 한 날짜가 바뀌어도 계속 이어져요 · 완료 기록은 <b>취소</b>로 되돌릴 수 있어요</div>' +
      '<div class="prayer-log" id="prayerTodayLog"><div class="sub-title">오늘 완료 ' + todayDoneKeys.length + '회' + (todayDoneKeys.length > 1 ? ' · 인정 1회' : '') + (todayUndoneN > 0 ? ' · 진행 중·미달 ' + todayUndoneN + '건' : '') + '</div><div class="pr-list pr-list-today">' + todayHtml + '</div></div>' +
      '<div class="prayer-log prayer-log-week" id="prayerWeekLog"><div class="sub-title pr-head pr-head-week"><span class="pr-head-main"><span class="pr-week-badge">이번 주</span> 완료 ' + wkDoneN + '회' + (wkDoneN > wkAccepted ? ' · 인정 ' + wkAccepted + '회' : '') + (wkUndoneN > 0 ? ' · 진행 중·미달 ' + wkUndoneN + '건' : '') + '</span>' + (wkRecs.length ? '<span class="pr-head-sum">합계 ' + C.esc(M.fmtPrayerDuration(wkTotalSec)) + '</span>' : '') + '</div><div class="pr-list pr-list-week">' + weekHtml + '</div></div>' +
      pastLogHtml;
  };
  /* 기도 완료 기록 취소 (본인 기록 또는 오너) */
  M.cancelPrayer = function (date, pk, ukey) {
    var me = C.auth.me(); if (!me) return;
    var owner = ukey || me.key;
    if (owner !== me.key && !C.auth.isOwner()) { C.toast('본인 기록 또는 오너만 취소할 수 있습니다.', 'info'); return; }
    if (!C.isYmd(date) || !pk) return;
    /* 1225-96: 지난 날짜 기도 기록은 조회만 — 새로 체크·추가·수정·삭제·타이머 반영 불가 (오늘 기록만 조작) */
    if (M.isMcPast(date)) { C.toast(M.PR_PAST_MSG, 'info'); return; }
    C.confirmBox('이 기도 완료 기록을 취소할까요?', async function () {
      try {
        var tmpPrefix = 'tmpq_';
        var isTmp = pk.indexOf(tmpPrefix) === 0;
        if (isTmp) {
          /* 1225-102: 아직 서버에 올라가지 않은 임시(대기 큐) 기록 취소 — 서버 요청 없이 큐·로컬만 지운다 */
          var cidT = pk.slice(tmpPrefix.length);
          var q = M.prQueueGet(); if (q[cidT]) { delete q[cidT]; M.prQueueSet(q); }
          try { C.applyLocal('together_mission_prayer/' + owner + '/' + date + '/' + pk, 'DELETE', null); } catch (e0) {}
          try { if (C._notifyData) C._notifyData('together_mission_prayer/' + owner + '/' + date); } catch (e1) {}
          try { M.prUpdateOfflineNoteDom(); } catch (e1b) {}
        } else {
          await C.db.del('together_mission_prayer/' + owner + '/' + date + '/' + pk);
        }
        /* 1225-102: 취소한 기록이 지금 진행 중인 세션의 기록이면 세션 키를 비우고 자동 재완료를 막는다 */
        try {
          var st = M.prState();
          if (owner === me.key && st.date === date) {
            var strip = false;
            if (isTmp && st.cid === pk.slice(tmpPrefix.length)) strip = true;
            if (!isTmp && st.recKey === pk) strip = true;
            if (strip) { st.recKey = ''; st.cid = ''; st.cancelDone = true; st.autoSaved = true; st.doneQueued = false; M.prSave(st); }
          }
        } catch (e2) {}
        C.toast('기도 완료 기록을 취소했습니다.', 'info');
        if (M.sheetKey === 'prayer') M.renderSheetBody();
        M.refreshViews();
      } catch (e) {}
    }, { title: '기도 기록 취소', ok: '기록 취소' });
  };

  M.sheetPieceHtml = function () {
    var cfg = M.cfg();
    var edP = M.editingPiece ? (C.data.together_mission_piece || {})[M.editingPiece] : null;
    var link = edP ? (edP.link || '') : (cfg.pieceDefaultLink || '');
    var text = edP ? (edP.text || '') : '';
    var linkTitle = edP ? (edP.linkTitle || '') : '';
    M._pieceBase = { link: link, text: text, linkTitle: linkTitle };
    M._titleAuto = '';
    var previewTxt = linkTitle ? ('🔗 ' + linkTitle) : (link ? ('🔗 ' + M.linkLabel(link, '')) : '');
    return M.mqOfflineNoteHtml() + '<label class="flabel" for="pieceLink">조각말씀 링크 (공통/개인 URL)</label>' +
      '<div class="field-with-btn"><input class="input" id="pieceLink" type="url" inputmode="url" placeholder="https://..." value="' + C.esc(link) + '" oninput="TG.missions.onPieceLinkInput()" onblur="TG.missions.onPieceLinkInput()" onpaste="setTimeout(function(){TG.missions.onPieceLinkInput();},0)">' +
      '<button type="button" class="btn ghost" id="pieceOpenBtn" onclick="TG.missions.openLink(TG.val(\'pieceLink\'))">열기 ↗</button></div>' +
      '<input class="input piece-title-input" id="pieceLinkTitle" type="text" maxlength="120" placeholder="' + C.esc(M.TITLE_PH) + '" value="' + C.esc(linkTitle) + '" oninput="TG.missions._titleManual=true">' +
      '<div class="piece-title-chip" id="pieceLinkPreview">' + (previewTxt ? C.esc(previewTxt) : '') + '</div>' +
      (cfg.pieceDefaultLink && !edP ? '<div class="foot-note">기본 링크: <button type="button" class="linklike" onclick="TG.missions.openLink(\'' + C.esc(cfg.pieceDefaultLink).replace(/'/g, '&#39;') + '\')">' + C.esc(cfg.pieceDefaultLink) + '</button></div>' : '') +
      '<label class="flabel" for="pieceText">' + (edP ? '묵상글 수정 (' + C.fmtShort(edP.date) + ')' : '오늘의 묵상글') + '</label>' +
      '<textarea class="input textarea" id="pieceText" rows="3" placeholder="오늘 조각말씀에서 받은 은혜를 적어 보세요">' + C.esc(text) + '</textarea>' +
      '<div class="btn-row">' +
      '<button type="button" class="btn primary" id="pieceSaveBtn" onclick="TG.missions.savePiece()">' + (edP ? '묵상 수정 저장' : '묵상 등록') + '</button>' +
      (edP ? '<button type="button" class="btn ghost" onclick="TG.missions.cancelEditPiece()">취소</button>' : '') +
      '</div>' +
      '<div class="foot-note" id="pieceOnceNote">하루에 여러 번 올려도 미션 인정은 1회 · 올린 글은 모두 보관돼요</div>' +
      M.allListHtml('piece');
  };

  M.sheetThanksHtml = function () {
    var edT = M.editingThanks ? (C.data.together_mission_thanks || {})[M.editingThanks] : null;
    var title = edT ? (edT.title || '') : '';
    var text = edT ? (edT.text || '') : '';
    M._thanksBase = { title: title, text: text };
    return M.mqOfflineNoteHtml() + '<label class="flabel" for="thanksTitle">' + (edT ? '제목 수정 (' + C.fmtShort(edT.date) + ')' : '감사 제목') + '</label>' +
      '<input class="input" id="thanksTitle" type="text" placeholder="예: 오늘도 지켜 주셔서 감사" value="' + C.esc(title) + '">' +
      '<label class="flabel" for="thanksText">감사 내용</label>' +
      '<textarea class="input textarea" id="thanksText" rows="3" placeholder="감사한 일을 적어 보세요">' + C.esc(text) + '</textarea>' +
      '<div class="btn-row">' +
      '<button type="button" class="btn primary" id="thanksSaveBtn" onclick="TG.missions.saveThanks()">' + (edT ? '감사일기 수정 저장' : '감사일기 등록') + '</button>' +
      (edT ? '<button type="button" class="btn ghost" onclick="TG.missions.cancelEditThanks()">취소</button>' : '') +
      '</div>' +
      '<div class="foot-note" id="thanksOnceNote">하루에 여러 번 올려도 미션 인정은 1회 · 올린 글은 모두 보관돼요</div>' +
      M.allListHtml('thanks');
  };

  function trunc(s, n) {
    s = String(s || '').replace(/\s+/g, ' ').trim();
    return s.length > n ? s.slice(0, n) + '…' : s;
  }
  M.countMyEntries = function (kind, ukey, from, to) {
    var col = kind === 'piece' ? C.data.together_mission_piece : C.data.together_mission_thanks;
    var n = 0;
    for (var id in col) { var e = col[id]; if (e && e.userKey === ukey && e.date >= from && e.date <= to) n++; }
    return n;
  };
  M.latestMyEntry = function (kind, ukey) {
    var list = M.allEntries(kind);
    for (var i = 0; i < list.length; i++) if (list[i].userKey === ukey) return list[i];
    return null;
  };

  /* 4개 미션 컴팩트 요약 카드 (① 성경읽기 · ② 기도 10분 · ③ 조각말씀 · ④ 감사일기) — 누르면 팝업 */
  M.summaryCardHtml = function (d, me, today) {
    var cfg = M.cfg(), cy = M.cycleStatus(me.key), k = d.k;
    var st = cy.status[k], freq = cfg[k].freq, weekly = freq === 'weekly';
    var target = cfg[k].weeklyTarget, wInfo = cy.weeklyInfo ? cy.weeklyInfo[k] : null;
    var wkS = C.weekStart(today);
    var statusLbl = st === 'done' ? (weekly ? '이번 주 완료 ✓' : '완료 ✓') : (st === 'doing' ? (weekly && target > 1 ? '주 ' + target + '회 중 ' + ((wInfo && wInfo.count) || 0) + '회' : '진행 중') : '미완료');
    var pillCls = st === 'done' ? 'ok' : (st === 'doing' ? 'doing' : 'todo');
    var sub = '';
    if (k === 'mcheyne') {
      var mst = M.mcheyneState(me.key, today), c = mst.filter(Boolean).length;
      /* 1225-69: 오늘의 성경이 있는 날은 5본문 기준 — 4본문만 읽으면 4/5 미완료 */
      var tbToday = M.todayBibleOf(today);
      var tbTodayDone = tbToday ? M.todayBibleState(me.key, today) : false;
      var reqToday = tbToday ? 5 : 4;
      if (tbTodayDone) c++;
      sub = '오늘 본문 <b>' + c + '/' + reqToday + '</b>' + (c === reqToday ? ' 모두 읽음' : '');
    } else if (k === 'prayer') {
      var s = M.prState();
      var pSec = Math.floor(M.prElapsedMs() / 1000);
      var pTxt = fmtElapsed(pSec);
      var pDone = pSec >= TIMER_SEC;
      var myP = ((C.data.together_mission_prayer || {})[me.key] || {})[today] || {};
      var nP = 0; for (var pkk in myP) if (myP[pkk] && M.prayerRecDone(myP[pkk])) nP++;   // 1225-102: 완료된 기록만 인정
      if (s.running) sub = (pDone ? '10분 달성! 계속 기도 중 ' : '기도 중 ') + '<span class="msum-time" id="missionPrayerTime">' + pTxt + '</span>';
      else if (pSec > 0) sub = (pDone ? '10분 달성 · 일시정지 ' : '일시정지 ') + '<span class="msum-time" id="missionPrayerTime">' + pTxt + '</span>';
      else if (nP > 0) sub = '오늘 완료 ' + nP + '회' + (nP > 1 ? ' · 인정 1회' : ' · 10분 기도 기록');
      else sub = '10분 스톱워치로 기도해요';
    } else {
      /* 1225-56: 글은 모두 보존·표시하되 미션 인정은 하루 1회 */
      var tN = M.countMyEntries(k, me.key, today, today);
      var tA = M.acceptedDays(k, me.key, today, today);
      var wA = M.acceptedDays(k, me.key, wkS, today);
      var latest = M.latestMyEntry(k, me.key);
      var line = latest ? trunc(k === 'piece' ? latest.text : (latest.title || latest.text), 26) : '';
      sub = '오늘 ' + tA + '회 인정 (작성 ' + tN + '건) · 이번 주 ' + wA + (weekly ? '/' + target : '') + '회' + (line ? ' · <span class="msum-latest">' + C.esc(line) + '</span>' : '');
    }
    var label = k === 'mcheyne' ? '① 성경읽기'
      : k === 'prayer' ? '② 기도 10분'
      : k === 'piece' ? '③ 조각말씀 나누기'
      : '④ 감사일기';
    var cardId = { mcheyne: 'mcheyneCard', prayer: 'prayerCard', piece: 'pieceCard', thanks: 'thanksCard' }[k];
    return '<button type="button" class="card mission-sum sum-' + st + '" id="' + cardId + '" data-k="' + k + '" onclick="TG.missions.openMission(\'' + k + '\')">' +
      '<span class="msum-ico">' + d.icon + '</span>' +
      '<span class="msum-main"><span class="msum-top"><b class="msum-name">' + label + '</b>' +
      '<span class="msum-freq">' + M.freqLabel(freq, target) + '</span>' +
      '<span class="pill ' + pillCls + '">' + statusLbl + '</span></span>' +
      '<span class="msum-sub">' + sub + '</span></span>' +
      '<span class="chev">›</span></button>';
  };

  /* 1225-65: 내 미션 맨 위 — 누적 벌금 요약 카드 (기준일~오늘 전 기간 · 연도 경계 없이 합산 · 본인 정산도 모든 연도 합산) */
  M.myFineSummaryCardHtml = function (me, today) {
    if (!me) return '';
    var sm = M.fineCumSummary(me.key);
    var entryRows = sm.entries.length ? sm.entries.map(function (e) {
      return '<div class="my-fine-entry" data-entry="' + C.esc(e.id) + '" data-year="' + e.year + '">' +
        '<span class="mfe-date">' + C.fmtShort(e.date) + '<span class="mfe-yr muted small">' + e.year + '</span></span>' +
        '<b class="mfe-amt">' + C.won(e.amount) + '</b>' +
        '<button type="button" class="mini-btn danger my-fine-del" data-entry="' + C.esc(e.id) + '" aria-label="정산 기록 삭제" onclick="TG.missions.deleteFineSettlement(\'' + C.esc(e.id) + '\',\'' + C.esc(me.key) + '\',' + e.year + ')">🗑</button></div>';
    }).join('') : '<div class="my-fine-empty muted small">아직 정산 기록이 없습니다.</div>';
    return '<div class="card my-fine-card" id="myFineSummaryCard">' +
      '<div class="card-head my-fine-head"><div><div class="card-title">💰 누적 벌금 요약</div>' +
      '<div class="card-sub">기준일 ' + C.esc(sm.startDate) + '부터 누적 · 연도가 바뀌어도 이어서 합산 · 회계와 별도</div></div></div>' +
      '<div class="my-fine-grid" id="myFineGrid">' +
        '<div class="my-fine-tile"><div class="mfl">전체 누적 벌금</div><div class="mfv" id="myFineAllTotal">' + C.won(sm.allFine) + '</div></div>' +
        '<div class="my-fine-tile"><div class="mfl">내 벌금</div><div class="mfv" id="myFineMine">' + C.won(sm.myFine) + '</div></div>' +
        '<div class="my-fine-tile"><div class="mfl">정산 완료</div><div class="mfv paid" id="myFineSettled">' + C.won(sm.settled) + '</div></div>' +
        '<div class="my-fine-tile"><div class="mfl">미정산분</div><div class="mfv unpaid" id="myFineRemain">' + C.won(sm.remaining) + '</div></div>' +
      '</div>' +
      '<div class="my-fine-actions">' +
        '<button type="button" class="btn primary small" id="myFineSettleBtn" onclick="TG.missions.openFineSettle()">＋ 정산 입력</button>' +
        '<span class="muted small">본인 계정으로 직접 정산 금액·날짜를 기록합니다</span>' +
      '</div>' +
      '<details class="my-fine-list" id="myFineListDetails"' + (sm.entries.length ? ' open' : '') + '>' +
        '<summary id="myFineListSummary">내 정산 기록 <span class="muted small">' + sm.entries.length + '건 · 전체 연도 합산</span></summary>' +
        '<div class="my-fine-entries" id="myFineList">' + entryRows + '</div>' +
      '</details>' +
      '</div>';
  };

  /* 내 미션 첫 화면: 연간 벌금 요약 + 진행률 카드 + 4개 컴팩트 요약 카드만 (긴 폼·달력·타이머는 팝업으로) */
  M.renderMine = function () {
    var me = C.auth.me(); if (!me) return '';
    var today = C.today();
    var notPartBanner = M.isParticipant(me.key) ? '' :
      '<div class="notice" id="notParticipantNote">🔔 현재 미션 참여 대상이 아닙니다. 관리자/오너가 참여자로 추가하면 함께 시작할 수 있습니다. 아래에서 다른 참가자들의 현황과 기록은 그대로 볼 수 있습니다.</div>';
    return M.mqOfflineNoteHtml() + notPartBanner +
      M.myFineSummaryCardHtml(me, today) +
      M.renderProgress(me) +
      '<div class="mission-sums" id="missionSums">' + M.DEFS.map(function (d) { return M.summaryCardHtml(d, me, today); }).join('') + '</div>';
  };

  /* 시트 전체를 다시 그려도 달력이 보이던 스크롤 위치를 잃지 않게 하는 도우미 */
  M._sheetScrollTop = function () { var b = C.$('sheetBody'); return b ? (b.scrollTop || 0) : 0; };
  M._restoreSheetScroll = function (top) { var b = C.$('sheetBody'); if (b) { try { b.scrollTop = top; } catch (e) {} } };
  M._scrollMcTo = function (id, block) {
    try { var el = C.$(id); if (el && el.scrollIntoView) el.scrollIntoView({ block: block || 'start', behavior: 'smooth' }); } catch (e) {}
  };
  M.mcStep = function (n) {
    var top = M.mcCalOpen ? M._sheetScrollTop() : null;
    M.mcDate = C.addDays(M.mcDate || C.today(), n); M.mcMonth = M.mcDate.slice(0, 7);
    M.renderSheetBody();
    if (top !== null) M._restoreSheetScroll(top);
  };
  M.setMcDate = function (d) {
    if (!C.isYmd(d)) return;
    /* 1225-56: 미래 날짜도 열어 볼 수는 있지만 체크는 잠김(내일 00:00 이후 해제) */
    if (d < '2020-01-01') d = '2020-01-01';
    var top = (M.sheetKey === 'mcheyne' && M.mcCalOpen) ? M._sheetScrollTop() : null;
    M.mcDate = d; M.mcMonth = d.slice(0, 7);
    if (M.sheetKey === 'mcheyne') { M.renderSheetBody(); if (top !== null) M._restoreSheetScroll(top); }
    else M.render(C.$('app'));
  };
  var LATE_TOAST = '읽음 기록 완료 (자정 이후 지각 체크 · 벌금은 부과됩니다)';
  M.LATE_TOAST = LATE_TOAST;
  /* 1225-68: 오늘의 성경 카드 본문 탭 → 읽음 체크/해제 (내일 이후 날짜는 자정까지 잠금)
     1225-97: 이미 완료된 상태에서 해제할 때는 항상 인앱 확인 팝업(취소/해제) — 확인 뒤에만 해제 저장 */
  M.toggleTodayBible = async function (ymd, opts) {
    try {
      var me = C.auth.me(); if (!me) return false;
      ymd = C.isYmd(ymd) ? ymd : (M.mcDate || C.today());
      if (M.isMcFuture(ymd)) { C.toast(M.MC_FUTURE_MSG, 'info'); return false; }
      if (M.isMcPast(ymd)) { C.toast(M.MC_PAST_MSG, 'info'); return false; }   /* 1225-96: 지난 날짜 체크 잠금 */
      var was = M.todayBibleState(me.key, ymd);
      if (was && !(opts && opts.confirmed)) {
        var tbItem = M.todayBibleOf(ymd);
        var tbLabel = tbItem ? (tbItem.label || (tbItem.bookName + ' ' + tbItem.chapter + '장')) : '';
        C.confirmBox((tbLabel ? '「' + tbLabel + '」 ' : '') + '오늘의 성경 읽음 체크를 해제할까요?', function () { M.toggleTodayBible(ymd, { confirmed: true }); }, { title: '읽음 체크 해제', ok: '해제' });
        return false;
      }
      var on = await M.toggleTodayBibleAt(ymd);
      /* 1225-74: 지난 날짜의 뒤늦은 체크 → 맥체인 토글과 같은 지각 안내(벌금 부과) */
      if (on && !was && M.isLateFor('mcheyne', ymd)) C.toast(LATE_TOAST, 'info');
      M.refreshViews();
      /* 1225-97: 확인 팝업에서 해제를 마쳤는데 이 날짜의 말씀 뷰어가 열려 있으면 함께 닫는다 */
      if (!on && opts && opts.confirmed) M.maybeCloseBibleViewer(ymd, 'todayBible');
      return on;
    } catch (e) { if (!e.code) C.toast(e.message || '오류', e.future ? 'info' : 'error'); return false; }
  };
  /* 1225-97: 확인 팝업에서 해제를 마친 뒤, 같은 날짜·같은 본문의 말씀 뷰어가 열려 있으면 닫는다 */
  M.maybeCloseBibleViewer = function (ymd, mode, idx) {
    try {
      var B = C.bible;
      if (!B || !B.isOpen || !B.isOpen()) return;
      if (B.state.ymd !== ymd) return;
      if (mode === 'todayBible' && B.state.mode !== 'todayBible') return;
      if (mode === 'mcheyne' && (B.state.mode !== 'mcheyne' || (idx != null && B.state.idx !== idx))) return;
      B.close();
    } catch (e) {}
  };
  /* 1225-97: 성경읽기 체크 토글 — 완료된 본문을 해제할 때는 항상 확인 팝업(취소/해제) 1회 */
  M.mcToggle = async function (i, opts) {
    try {
      var me = C.auth.me(); if (!me) return false;
      var ymd = M.mcDate || C.today();
      if (M.isMcFuture(ymd)) { C.toast(M.MC_FUTURE_MSG, 'info'); return false; }
      if (M.isMcPast(ymd)) { C.toast(M.MC_PAST_MSG, 'info'); return false; }   /* 1225-96: 지난 날짜 체크 잠금 */
      var was = !!M.mcheyneState(me.key, ymd)[i];
      if (was && !(opts && opts.confirmed)) {
        var refs = M.refsOf(ymd, me.key) || [];
        var rLabel = refs[i] ? M.refLabel(refs[i]) : '';
        C.confirmBox((rLabel ? '「' + rLabel + '」 ' : '') + '읽음 체크를 해제할까요?', function () { M.mcToggle(i, { confirmed: true }); }, { title: '읽음 체크 해제', ok: '해제' });
        return false;
      }
      await M.toggleMcheyne(ymd, i);
      if (!was && M.isLateFor('mcheyne', ymd)) C.toast(LATE_TOAST, 'info');
      M.refreshViews();
      return true;
    } catch (e) { if (!e.code) C.toast(e.message || '오류', e.future ? 'info' : 'error'); return false; }
  };
  /* 본문 뷰어 등 외부에서 특정 날짜·구절 체크 토글 (토스트는 호출자가 처리) */
  M.mcToggleAt = async function (ymd, i) {
    try {
      await M.toggleMcheyne(ymd, i);
      if (M.refreshViews) M.refreshViews();
      return true;
    } catch (e) { if (!e.code) C.toast(e.message || '오류', e.future ? 'info' : 'error'); return false; }
  };
  /* 1225-69: 성경읽기 필수 본문 전체 체크 / 해제 — 오늘의 성경이 있는 날은 맥체인 4본문 + _todayBible[ymd] = 5본문 함께
     1225-97: 전체 해제는 인앱 확인 팝업(취소/해제) 1회 뒤에만 해제 */
  M.mcSetAll = async function (on, opts) {
    try {
      var me = C.auth.me(); if (!me) return false;
      var ymd = M.mcDate || C.today();
      if (M.isMcFuture(ymd)) { C.toast(M.MC_FUTURE_MSG, 'info'); return false; }
      if (M.isMcPast(ymd)) { C.toast(M.MC_PAST_MSG, 'info'); return false; }   /* 1225-96: 지난 날짜 전체 체크 잠금 */
      if (!M.refsOf(ymd, me.key)) throw new Error('이 날짜는 맥체인 읽기표에 없습니다.');
      var hasTb = !!M.todayBibleOf(ymd);
      var reqN = hasTb ? 5 : 4;
      if (!on && !(opts && opts.confirmed)) {
        C.confirmBox('이 날 읽음 체크(' + reqN + '본문)를 모두 해제할까요?', function () { M.mcSetAll(false, { confirmed: true }); }, { title: '전체 읽음 체크 해제', ok: '해제' });
        return false;
      }
      var base = 'together_mission_mcheyne/' + me.key;
      var late = on ? M.isLateFor('mcheyne', ymd) : false;
      if (on) {
        var ts = Date.now();
        var meta = { 0: { completedAt: ts, late: late }, 1: { completedAt: ts, late: late }, 2: { completedAt: ts, late: late }, 3: { completedAt: ts, late: late } };
        /* 평탄 multi-path PATCH — 날짜 노드 0~3·_meta 와 _todayBible/<ymd> 를 한 번에 기록 */
        var patchOn = {};
        patchOn[ymd + '/0'] = true; patchOn[ymd + '/1'] = true; patchOn[ymd + '/2'] = true; patchOn[ymd + '/3'] = true;
        patchOn[ymd + '/_meta'] = meta;
        /* 1225-74: 오늘의 성경도 새 형식 { done, completedAt, late } 로 — 맥체인 메타와 같은 지각 기준 */
        if (hasTb) patchOn['_todayBible/' + ymd] = { done: true, completedAt: ts, late: late };
        await C.db.patch(base, patchOn);
      } else {
        /* 평탄 multi-path PATCH null — 날짜 노드와 _todayBible/<ymd> 함께 해제 */
        var patchOff = {};
        patchOff[ymd] = null;
        if (hasTb) patchOff['_todayBible/' + ymd] = null;
        await C.db.patch(base, patchOff);
      }
      if (on && late) C.toast(LATE_TOAST, 'info');
      else C.toast(on ? reqN + '본문 모두 읽음으로 체크했습니다.' : reqN + '본문 체크를 해제했습니다.', on ? 'success' : 'info');
      M.refreshViews();
      return true;
    } catch (e) { if (!e.code) C.toast(e.message || '오류', 'error'); return false; }
  };
  /* 1225-101: 1독 기간 입력·저장·초기화 함수 제거 — 기간 설정 자체가 없어졌고(항상 그 해 자동 집계), 기존 DB mcheynePeriod 는 무시한다 */
  M.toggleCal = function () {
    M.mcCalOpen = !M.mcCalOpen;
    M.renderSheetBody();
    /* 다시 그리면 스크롤이 맨 위로 가므로, 열 때는 달력으로·닫을 때는 버튼 위치로 이동 */
    if (M.mcCalOpen) M._scrollMcTo('mcCalWrap', 'start');
    else M._scrollMcTo('mcCalBtn', 'center');
  };
  M.calMove = function (n) {
    if (!M.mcMonth) M.mcMonth = (M.mcDate || C.today()).slice(0, 7);
    var top = M._sheetScrollTop();
    var p = M.mcMonth.split('-'); var d = new Date(+p[0], +p[1] - 1 + n, 1);
    M.mcMonth = d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2);
    M.renderSheetBody();
    M._restoreSheetScroll(top);
  };
  M.calHtml = function (ukey, sel, monthStr) {
    var first = monthStr + '-01', last = C.monthEnd(first);
    var startDow = C.dow(first);
    var cells = [];
    for (var i = 0; i < startDow; i++) cells.push('<div class="cal-cell dim"></div>');
    var today = C.today();
    C.rangeDays(first, last).forEach(function (dt) {
      var refs = M.refsOf(dt, ukey); var st = refs ? M.mcheyneState(ukey, dt) : [false, false, false, false];
      var c = st.filter(Boolean).length;
      /* 1225-69: 오늘의 성경이 있는 날은 맥체인 4 + 오늘의 성경 1 = 5본문 완료 기준(점 5개) */
      var tbItem = M.todayBibleOf(dt);
      var tbOk = tbItem ? M.todayBibleState(ukey, dt) : false;
      var dayDone = c === 4 && (!tbItem || tbOk);
      var lateAll = dayDone && !M.mcheyneDayOnTime(ukey, dt);
      var cls = 'cal-cell' + (dt === sel ? ' sel' : '') + (dt === today ? ' today' : '') + (dayDone ? ' done' : '') + (lateAll ? ' late' : '') + (!refs ? ' noref' : '') + (dt > today ? ' future' : '');
      var dots = refs ? '<span class="cal-dots">' + st.map(function (b) { return '<i class="' + (b ? 'on' : '') + '"></i>'; }).join('') + (tbItem ? '<i class="tb' + (tbOk ? ' on' : '') + '"></i>' : '') + '</span>' : '<span class="cal-dots noref">–</span>';
      cells.push('<button type="button" class="' + cls + '"' + (dt > today ? ' disabled' : '') + ' onclick="TG.missions.setMcDate(\'' + dt + '\')"><span class="cal-d">' + C.parseYmd(dt).getDate() + '</span>' + dots + '</button>');
    });
    var pm = monthStr.split('-');
    return '<div class="calendar" id="mcCalWrap">' +
      '<div class="cal-head"><button type="button" class="icon-btn" onclick="TG.missions.calMove(-1)" aria-label="이전 달">◀</button><b>' + pm[0] + '년 ' + (+pm[1]) + '월</b><button type="button" class="icon-btn" onclick="TG.missions.calMove(1)" aria-label="다음 달">▶</button></div>' +
      '<div class="cal-grid">' + ['일', '월', '화', '수', '목', '금', '토'].map(function (w, ix) { return '<div class="cal-w' + (ix === 0 ? ' sun' : (ix === 6 ? ' sat' : '')) + '">' + w + '</div>'; }).join('') + cells.join('') + '</div>' +
      '<div class="foot-note">점 = 그날 본문(맥체인 4 + 오늘의 성경 1, 있는 날만 점 5개) · 모두 채워지면 완료(초록)</div>' +
      '</div>';
  };

  /* ---------------- 전체 현황 · 벌금 (모든 미션 주 단위 월~일 정산) ---------------- */
  /* ---------- 벌금 입금 완료 / 미납 (1223-13) — 회계(together_accounting)와 완전 별개 ----------
     저장: together_mission_config/finePaid/<weekKey>/<userKey> = { paid:true, paidAt, by } (미납 전환 시 삭제) */
  M.finePaidMap = function () {
    var raw = C.data.together_mission_config || {};
    return (raw.finePaid && typeof raw.finePaid === 'object') ? raw.finePaid : {};
  };
  M.finePaidRec = function (weekKey, userKey) {
    var w = M.finePaidMap()[weekKey];
    if (!w || typeof w !== 'object') return null;
    var r = w[userKey];
    if (!r) return null;
    return (typeof r === 'object') ? r : { paid: r === true };
  };
  M.finePaidOf = function (weekKey, userKey) {
    var r = M.finePaidRec(weekKey, userKey);
    return !!(r && r.paid);
  };
  M.toggleFinePaid = async function (weekKey, userKey) {
    if (!C.auth.isOfficer()) { C.toast('벌금 입금 처리는 오너·관리자·임원만 할 수 있습니다.', 'info'); return false; }
    if (!C.isYmd(weekKey) || !userKey) return false;
    var cur = M.finePaidOf(weekKey, userKey);
    var next = !cur;
    var me = C.auth.me();
    try {
      if (next) await C.db.set('together_mission_config/finePaid/' + weekKey + '/' + userKey, { paid: true, paidAt: Date.now(), by: me ? me.key : '' });
      else await C.db.del('together_mission_config/finePaid/' + weekKey + '/' + userKey);
      if (next) C.toast(M.userName(userKey) + ' 님 ' + C.fmtShort(weekKey) + ' 주 벌금을 입금 완료로 표시했습니다.', 'success');
      return next;
    } catch (e) { if (!e.code) C.toast(e.message || '오류', 'error'); return cur; }
  };
  /* 기간의 참여자별 입금 완료 금액 — 주차 정산은 그 주 1개, 연별(연간)은 기간 내 주별 합산 */
  M.finePaidReport = function (rep, kind) {
    var byUser = {}, totalPaid = 0;
    var users = (rep && rep.users) || [];
    var pKind = (rep && rep.period && rep.period.kind) || '';
    var isWeek = pKind ? (pKind === 'week' || pKind === 'weekpick') : (kind === 'weekpick');
    if (kind === 'all' && pKind === 'all') isWeek = false;
    if (isWeek) {
      var ws = (rep.period && C.isYmd(rep.period.weekStart)) ? rep.period.weekStart : C.weekStart(M.periodWeek || C.today());
      users.forEach(function (u) {
        var paid = (u.totalFine > 0 && M.finePaidOf(ws, u.key)) ? u.totalFine : 0;
        byUser[u.key] = { paid: paid, unpaid: u.totalFine - paid, full: u.totalFine > 0 && paid >= u.totalFine, any: paid > 0, weekKey: ws };
        totalPaid += paid;
      });
      return { kind: 'week', weekKey: ws, byUser: byUser, totalPaid: totalPaid, totalUnpaid: Math.max(0, rep.totalFine - totalPaid) };
    }
    var weeks = M.weeksList().filter(function (w) {
      return !rep.period || (w >= rep.period.from && w <= rep.period.to);
    });
    var sums = {};
    weeks.forEach(function (w) {
      var r = M.report(M.weekRange(w));
      r.users.forEach(function (u) {
        if (!sums[u.key]) sums[u.key] = 0;
        if (u.totalFine > 0 && M.finePaidOf(w, u.key)) sums[u.key] += u.totalFine;
      });
    });
    users.forEach(function (u) {
      var paid = Math.min(u.totalFine, sums[u.key] || 0);
      byUser[u.key] = { paid: paid, unpaid: u.totalFine - paid, full: u.totalFine > 0 && paid >= u.totalFine, any: paid > 0, weekKey: '' };
      totalPaid += paid;
    });
    return { kind: pKind === 'year' ? 'year' : 'all', weekKey: '', byUser: byUser, totalPaid: totalPaid, totalUnpaid: Math.max(0, rep.totalFine - totalPaid) };
  };

  /* ---------- 1223-14: 본인 정산 기록 (together_mission_config/fineSettlements/<year>/<userKey>/<entryId>)
     entry = { amount:number, date:'YYYY-MM-DD', createdAt:ms } — 계정별로 본인이 직접 입력·삭제, 회계와 완전 별개 ---------- */
  M.fineSettlementsMap = function () {
    var raw = C.data.together_mission_config || {};
    return (raw.fineSettlements && typeof raw.fineSettlements === 'object') ? raw.fineSettlements : {};
  };
  M.fineSettleEntries = function (year, userKey) {
    var y = M.fineSettlementsMap()[String(year)] || {};
    var u = y[userKey] || {};
    var list = [];
    for (var id in u) {
      var e = u[id]; if (!e || typeof e !== 'object') continue;
      var amt = Math.max(0, Math.round(Number(e.amount) || 0));
      list.push({ id: id, amount: amt, date: C.isYmd(e.date) ? e.date : '', createdAt: Number(e.createdAt) || 0 });
    }
    list.sort(function (a, b) { return (b.date || '').localeCompare(a.date || '') || (b.createdAt || 0) - (a.createdAt || 0); });
    return list;
  };
  M.fineSettledTotal = function (year, userKey) {
    var list = M.fineSettleEntries(year, userKey), sum = 0;
    list.forEach(function (e) { sum += e.amount; });
    return sum;
  };
  M.fineSettleTotalsByUser = function (year) {
    var y = M.fineSettlementsMap()[String(year)] || {}, out = {};
    for (var k in y) {
      if (!y[k] || typeof y[k] !== 'object') continue;
      out[k] = M.fineSettledTotal(year, k);
    }
    return out;
  };
  /* 1225-65: 정산 기록 연도 합산 — 기존 fineSettlements/<YYYY>/<userKey> 구조 호환 유지, 모든 연도 합산 */
  M.fineSettleEntriesAll = function (userKey) {
    var map = M.fineSettlementsMap(), list = [];
    for (var y in map) {
      if (!/^\d{4}$/.test(y)) continue;
      var u = map[y] && typeof map[y] === 'object' ? map[y][userKey] : null;
      if (!u || typeof u !== 'object') continue;
      for (var id in u) {
        var e = u[id]; if (!e || typeof e !== 'object') continue;
        var amt = Math.max(0, Math.round(Number(e.amount) || 0));
        list.push({ id: id, year: Number(y), amount: amt, date: C.isYmd(e.date) ? e.date : '', createdAt: Number(e.createdAt) || 0 });
      }
    }
    list.sort(function (a, b) { return (b.date || '').localeCompare(a.date || '') || (b.createdAt || 0) - (a.createdAt || 0); });
    return list;
  };
  M.fineSettledTotalAll = function (userKey) {
    var list = M.fineSettleEntriesAll(userKey), sum = 0;
    list.forEach(function (e) { sum += e.amount; });
    return sum;
  };
  M.fineSettleTotalsByUserAll = function () {
    var map = M.fineSettlementsMap(), out = {};
    for (var y in map) {
      if (!/^\d{4}$/.test(y)) continue;
      var yu = map[y]; if (!yu || typeof yu !== 'object') continue;
      for (var k in yu) {
        if (!yu[k] || typeof yu[k] !== 'object') continue;
        out[k] = (out[k] || 0) + M.fineSettledTotal(y, k);
      }
    }
    return out;
  };
  /* 연도별 참여자 벌금 합계 맵 { userKey: totalFine } (호환 유지) */
  M.fineYearUserTotals = function (year) {
    var rep = M.report(M.fineYearRange(year)), out = {};
    rep.users.forEach(function (u) { out[u.key] = u.totalFine; });
    return { rep: rep, byUser: out };
  };
  /* 1225-65: 시작일~오늘 누적 참여자별 벌금 합계 맵 */
  M.fineCumUserTotals = function () {
    var rep = M.report(M.fineCumRange()), out = {};
    rep.users.forEach(function (u) { out[u.key] = u.totalFine; });
    return { rep: rep, byUser: out };
  };
  /* 1225-65: 시작일~오늘 누적 벌금 요약 (연도 경계 없이 전 기간 + 모든 연도 본인 정산 합산) */
  M.fineCumSummary = function (userKey) {
    var rep = M.report(M.fineCumRange());
    var mine = 0;
    rep.users.forEach(function (u) { if (u.key === userKey) mine = u.totalFine; });
    var entries = M.fineSettleEntriesAll(userKey);
    var settled = 0; entries.forEach(function (e) { settled += e.amount; });
    return {
      allFine: rep.totalFine, myFine: mine, settled: settled,
      remaining: Math.max(0, mine - settled), entries: entries, rep: rep,
      startDate: rep.startDate, today: C.today()
    };
  };
  M.fineYearSummary = function (year, userKey) {
    var rep = M.report(M.fineYearRange(year));
    var mine = 0;
    rep.users.forEach(function (u) { if (u.key === userKey) mine = u.totalFine; });
    var settled = M.fineSettledTotal(year, userKey);
    return {
      year: Number(year), allFine: rep.totalFine, myFine: mine, settled: settled,
      remaining: Math.max(0, mine - settled), entries: M.fineSettleEntries(year, userKey), rep: rep
    };
  };
  M.fmtFineAmount = function (el) {
    if (!el) return;
    var digits = String(el.value || '').replace(/[^0-9]/g, '').replace(/^0+(?=\d)/, '').slice(0, 12);
    el.value = digits ? Number(digits).toLocaleString('ko-KR') : '';
  };
  /* 1225-84: 정산 입금 계좌 — 관리 › 미션 설정에서 바꾸기 전까지 기본값(카카오뱅크 79797600111)을 표시한다.
     저장은 together_mission_config/settleAccount 하위 경로에만 한다(다른 미션 설정·기록 불변). */
  M.DEFAULT_SETTLE_ACCOUNT = { bank: '카카오뱅크', number: '79797600111' };
  M.getSettleAccount = function () {
    var raw = (C.data && C.data.together_mission_config) ? C.data.together_mission_config.settleAccount : null;
    if (raw && typeof raw === 'object') {
      var bank = String(raw.bank == null ? '' : raw.bank).trim();
      var number = String(raw.number == null ? '' : raw.number).trim();
      if (bank && number && /[0-9]/.test(number)) return { bank: bank, number: number };
    }
    return { bank: M.DEFAULT_SETTLE_ACCOUNT.bank, number: M.DEFAULT_SETTLE_ACCOUNT.number };
  };
  M.fineBankBoxHtml = function () {
    var acct = M.getSettleAccount();
    return '<div class="fine-bank-box" id="fineBankBox">' +
      '<div class="fine-bank-info">' +
        '<span class="fine-bank-label">입금 계좌</span>' +
        '<span class="fine-bank-name" id="fineBankName">' + C.esc(acct.bank) + '</span>' +
        '<b class="fine-bank-acct" id="fineBankNumber">' + C.esc(acct.number) + '</b>' +
      '</div>' +
      '<button type="button" class="fine-bank-copy" id="fineSettleCopyBtn" onclick="TG.missions.copyFineAccount()" aria-label="계좌번호 복사">복사</button>' +
      '</div>';
  };
  M._fineCopyFallback = function (text) {
    var ta;
    try {
      ta = document.createElement('textarea');
      ta.value = text; ta.setAttribute('readonly', '');
      ta.style.position = 'fixed'; ta.style.top = '-1000px'; ta.style.left = '-1000px'; ta.style.opacity = '0';
      (document.body || document.documentElement).appendChild(ta);
      try { ta.focus(); ta.select(); if (ta.setSelectionRange) ta.setSelectionRange(0, text.length); } catch (e) {}
      var ok = false;
      try { ok = !!(document.execCommand && document.execCommand('copy')); } catch (e2) { ok = false; }
      if (ta.parentNode) ta.parentNode.removeChild(ta);
      return ok;
    } catch (e) {
      if (ta && ta.parentNode) ta.parentNode.removeChild(ta);
      return false;
    }
  };
  M._fineCopyFeedback = function (ok) {
    var acct = M.getSettleAccount();
    if (!ok) { C.toast('복사가 안 됐어요. 계좌번호를 길게 눌러 직접 복사해 주세요.', 'info'); return false; }
    C.toast('계좌번호를 복사했습니다 (' + acct.number + ')', 'success');
    var btn = C.$('fineSettleCopyBtn');
    if (btn) {
      btn.textContent = '복사됨 ✓';
      btn.classList.add('copied');
      if (M._fineCopyTimer) clearTimeout(M._fineCopyTimer);
      M._fineCopyTimer = setTimeout(function () {
        var b = C.$('fineSettleCopyBtn');
        if (b) { b.textContent = '복사'; b.classList.remove('copied'); }
      }, 1500);
    }
    return true;
  };
  M.copyFineAccount = function () {
    var text = M.getSettleAccount().number;
    return new Promise(function (resolve) {
      var done = false;
      function fin(ok) { if (done) return; done = true; resolve(M._fineCopyFeedback(!!ok)); }
      try {
        if (window.navigator && navigator.clipboard && navigator.clipboard.writeText) {
          var pr = navigator.clipboard.writeText(text);
          if (pr && pr.then) { pr.then(function () { fin(true); }, function () { fin(M._fineCopyFallback(text)); }); return; }
          fin(true); return;
        }
      } catch (e) {}
      fin(M._fineCopyFallback(text));
    });
  };
  M.openFineSettle = function () {
    var me = C.auth.me(); if (!me) return;
    var sm = M.fineCumSummary(me.key), today = C.today();
    var html = '<div id="fineSettleModal" class="fine-settle-form">' +
      M.fineBankBoxHtml() +
      '<div class="card-sub">기준일 ' + C.esc(sm.startDate) + ' ~ 오늘 누적 · ' + C.esc(me.name || me.id || '') + ' 본인 정산 내역을 기록합니다.</div>' +
      '<label class="flabel" for="fineSettleAmount">정산 완료 금액 (원)</label>' +
      '<input class="input" id="fineSettleAmount" type="text" inputmode="numeric" placeholder="예: 10,000" oninput="TG.missions.fmtFineAmount(this)">' +
      '<label class="flabel" for="fineSettleDate">날짜</label>' +
      '<input class="input" id="fineSettleDate" type="date" value="' + today + '">' +
      '<div class="modal-actions"><button type="button" class="btn ghost" onclick="TG.closeModal()">취소</button>' +
      '<button type="button" class="btn primary" id="fineSettleSaveBtn" onclick="TG.missions.saveFineSettle()">저장</button></div>' +
      '<div class="foot-note">저장하면 이 계정의 누적 정산 완료 합계에 바로 반영됩니다(연도가 바뀌어도 이어서 합산) · 회계 장부와는 별도입니다</div>' +
      '</div>';
    C.modal('💰 정산 완료 입력', html);
    try { var a = C.$('fineSettleAmount'); if (a) a.focus(); } catch (e) {}
  };
  M.saveFineSettle = function () {
    var me = C.auth.me(); if (!me) return false;
    /* 1225-65: 저장 경로는 기존 구조(fineSettlements/<YYYY>/<userKey>) 유지 — 올해 버킷에 기록하고 누적 합산 */
    var year = String(C.today()).slice(0, 4);
    var rawAmt = String(C.val('fineSettleAmount')).replace(/[^0-9]/g, '');
    var amount = Math.round(Number(rawAmt));
    var date = C.val('fineSettleDate');
    if (!C.isYmd(date)) date = C.today();
    if (!amount || amount <= 0) { C.toast('정산 완료 금액을 1원 이상 입력하세요.', 'error'); return false; }
    if (amount > 999999999999) { C.toast('금액이 너무 큽니다.', 'error'); return false; }
    var entryId = 's' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    var rec = { amount: amount, date: date, createdAt: Date.now() };
    var p;
    try {
      p = C.db.set('together_mission_config/fineSettlements/' + year + '/' + me.key + '/' + entryId, rec);
      if (p && p.catch) p.catch(function () {});
    } catch (e) { if (!e.code) C.toast(e.message || '오류', 'error'); return false; }
    C.closeModal();
    C.toast('정산 완료 ' + C.won(amount) + '을 기록했습니다.', 'success');
    return true;
  };
  M.deleteFineSettlement = function (entryId, userKey, year) {
    var me = C.auth.me(); if (!me) return;
    var owner = userKey || me.key;
    if (owner !== me.key && !C.auth.isOwner()) { C.toast('본인 정산 기록만 삭제할 수 있습니다.', 'info'); return; }
    var y = (year == null || year === '' || !isFinite(Number(year))) ? null : Number(year);
    if (y == null) {
      var all = M.fineSettleEntriesAll(owner);
      for (var i = 0; i < all.length; i++) if (all[i].id === entryId) { y = all[i].year; break; }
    }
    if (y == null) y = Number(String(C.today()).slice(0, 4));
    if (!entryId) return;
    C.confirmBox('이 정산 기록을 삭제할까요?', function () {
      try {
        var p = C.db.del('together_mission_config/fineSettlements/' + y + '/' + owner + '/' + entryId);
        if (p && p.catch) p.catch(function () {});
        C.toast('정산 기록을 삭제했습니다.', 'info');
      } catch (e) {}
    });
  };
  M.setPeriod = function (kind) {
    kind = (kind === 'cum' || kind === 'year' || kind === 'all') ? 'cum' : 'weekpick'; // 1225-65: 주차 정산 · 누적(시작일~오늘)
    M.periodKind = kind;
    if (kind === 'weekpick' && !C.isYmd(M.periodWeek)) M.periodWeek = C.weekStart(C.today());
    if (C.saveRoute) C.saveRoute();
    M.render(C.$('app'));
  };
  M.setWeek = function (val) {
    if (!C.isYmd(val)) return;
    M.periodWeek = C.weekStart(val);
    M.periodKind = 'weekpick';
    if (C.saveRoute) C.saveRoute();
    M.render(C.$('app'));
  };
  M.stepWeek = function (n) {
    var weeks = M.weeksList();
    var cur = C.weekStart(C.today());
    var lo = weeks.length ? weeks[weeks.length - 1] : cur;
    var hi = weeks.length ? weeks[0] : cur;
    var next = C.addDays(C.weekStart(M.periodWeek || cur), n * 7);
    if (next < lo) next = lo;
    if (next > hi) next = hi;
    M.periodWeek = next; M.periodKind = 'weekpick';
    if (C.saveRoute) C.saveRoute();
    M.render(C.$('app'));
  };
  /* 1225-65: 주차 이동 — 현재 선택 주 라벨(YYYY년 M월 D일 (요일) ~ …) · 이번 주로 돌아가기 */
  M.fmtWeekFull = function (ws) {
    if (!C.isYmd(ws)) return '';
    var we = C.addDays(C.weekStart(ws), 6);
    var d1 = C.parseYmd(ws), d2 = C.parseYmd(we);
    var mo = function (d) { return (d.getMonth() + 1) + '월 ' + d.getDate() + '일 (' + C.DOW[d.getDay()] + ')'; };
    if (d1.getFullYear() === d2.getFullYear()) return d1.getFullYear() + '년 ' + mo(d1) + ' ~ ' + mo(d2);
    return d1.getFullYear() + '년 ' + mo(d1) + ' ~ ' + d2.getFullYear() + '년 ' + mo(d2);
  };
  M.goCurrentWeek = function () {
    M.periodWeek = C.weekStart(C.today());
    M.periodKind = 'weekpick';
    if (C.saveRoute) C.saveRoute();
    M.render(C.$('app'));
  };
  M.setPeriodMonth = function (v) { M.periodMonth = v; M.render(C.$('app')); };
  M.setFeed = function (kind) { M.feedKind = kind || 'all'; C.ui.mView = 'all'; if (C.saveRoute) C.saveRoute(); M.render(C.$('app')); };

  M.renderAll = function () {
    var me = C.auth.me();
    var kind = M.periodKind || 'weekpick';
    /* 1225-65: 주차 정산 · 누적(시작일~오늘). 기존 'year'/'all' 상태는 누적으로 해석 */
    if (kind === 'cum' || kind === 'year' || kind === 'all') kind = 'cum';
    else kind = 'weekpick';
    var weeks = M.weeksList();
    var curWs = C.weekStart(C.today());
    if (!C.isYmd(M.periodWeek)) M.periodWeek = curWs;
    if (kind === 'weekpick') {
      if (M.periodWeek > curWs) M.periodWeek = curWs;
      if (weeks.length && M.periodWeek < weeks[weeks.length - 1]) M.periodWeek = weeks[weeks.length - 1];
    }
    var isCum = kind === 'cum';
    var period = isCum ? M.fineCumRange() : M.periodRange('weekpick', M.periodWeek);
    var rep = M.report(period);
    var cfg = rep.cfg;
    var isThis = !isCum && period.weekStart === curWs;
    /* 1225-65: 본인 정산 완료·미정산분은 연도로 자르지 않고 시작일~오늘 누적 벌금과 모든 연도 정산 합계로 계산 */
    var cumTotals = M.fineCumUserTotals();
    var cumSettles = M.fineSettleTotalsByUserAll();
    var settleRowHtml = function (u) {
      var cumFine = (cumTotals.byUser && cumTotals.byUser[u.key]) || 0;
      var settled = cumSettles[u.key] || 0;
      var remain = Math.max(0, cumFine - settled);
      return '<div class="fine-settle-row" data-settle-user="' + C.esc(u.key) + '">본인 정산 완료 <b class="paid">' + C.won(settled) + '</b> · 미정산분 <b class="rem">' + C.won(remain) + '</b> <span class="muted small">(누적)</span></div>';
    };
    var settleTotalAll = 0, settleRemainAll = 0;
    cumTotals.rep.users.forEach(function (u) {
      var settledU = cumSettles[u.key] || 0;
      settleTotalAll += settledU;
      settleRemainAll += Math.max(0, (cumTotals.byUser[u.key] || 0) - settledU);
    });

    var periodBtns = [['weekpick', '주차 정산'], ['cum', '누적']].map(function (p) {
      return '<button type="button" class="seg-btn' + (kind === p[0] ? ' active' : '') + '" data-period="' + p[0] + '" onclick="TG.missions.setPeriod(\'' + p[0] + '\')">' + p[1] + '</button>';
    }).join('');

    /* 1225-65: 주차 이동 — ◀ 이전 주 / 현재 주 라벨 / 다음 주 ▶ (+ 이번 주 · 주 선택 드롭다운) */
    var weekPick = '';
    if (kind === 'weekpick') {
      var selWs = M.periodWeek;
      var loWs = weeks.length ? weeks[weeks.length - 1] : selWs;
      var optsHtml = weeks.map(function (ws) {
        return '<option value="' + ws + '"' + (ws === selWs ? ' selected' : '') + '>' + C.fmtShort(ws) + ' ~ ' + C.fmtShort(C.addDays(ws, 6)) + ' · ' + M.weekTag(ws) + '</option>';
      }).join('');
      weekPick = '<div class="week-nav" id="weekNav">' +
        '<button type="button" class="btn ghost small" id="weekPrev" title="이전 주" aria-label="이전 주" onclick="TG.missions.stepWeek(-1)"' + (weeks.length && selWs <= loWs ? ' disabled' : '') + '>◀</button>' +
        '<div class="week-current" id="weekLabel"><b class="week-current-range" id="weekRangeLabel">' + C.esc(M.fmtWeekFull(selWs)) + '</b><span class="week-current-tag" id="weekTagLabel">' + C.esc(M.weekTag(selWs)) + '</span></div>' +
        '<button type="button" class="btn ghost small" id="weekNext" title="다음 주" aria-label="다음 주" onclick="TG.missions.stepWeek(1)"' + (selWs >= curWs ? ' disabled' : '') + '>▶</button>' +
        '</div>' +
        '<div class="week-nav-sub" id="weekNavSub">' +
        (selWs !== curWs ? '<button type="button" class="btn primary small week-today-btn" id="weekToday" onclick="TG.missions.goCurrentWeek()">이번 주</button>' : '') +
        '<select class="input sm week-select" id="weekSelect" aria-label="주 선택 (월~일)" onchange="TG.missions.setWeek(this.value)">' + optsHtml + '</select>' +
        '</div>' +
        '<div class="foot-note week-nav-note" id="weekNavNote">기준일 ' + C.esc(rep.startDate) + ' 포함 주부터 볼 수 있고, 이번 주 이후(미래 주)는 진행 전이라 이동할 수 없습니다' + (selWs <= loWs ? ' · 기준일 이전 날짜는 벌금 미부과' : '') + '</div>';
    } else {
      weekPick = '<div class="week-nav fine-year-nav" id="cumNav">' +
        '<div class="fine-year-current" id="fineCumLabel">누적 벌금 <span class="muted small">기준일 ' + C.esc(rep.startDate) + ' ~ 오늘(' + C.today() + ') · 연도 구분 없이 합산</span></div>' +
        '</div>';
    }

    /* 주간 정산표: 참여자별 일별 미션 실패 합계 · 주별 미션 실패 합계 · 그 주 총 정산 벌금 */
    var split = function (u) {
      var daily = 0, weekly = 0, dailyFail = 0, weeklyFail = 0, inProg = false, inProgOk = false;
      M.DEFS.forEach(function (d) {
        var m = u.missions[d.k];
        if (m.freq === 'weekly') { weekly += m.fine; weeklyFail += m.fail; }
        else { daily += m.fine; dailyFail += m.fail; }
        if (m.inProgress) { inProg = true; if (m.inProgressOk) inProgOk = true; }
      });
      return { daily: daily, weekly: weekly, total: daily + weekly, dailyFail: dailyFail, weeklyFail: weeklyFail, inProg: inProg, inProgOk: inProgOk };
    };
    var totDaily = 0, totWeekly = 0;
    var settleRows = rep.users.length ? rep.users.map(function (u) {
      var s = split(u);
      totDaily += s.daily; totWeekly += s.weekly;
      var isn = me && me.key === u.key;
      return '<tr data-user="' + C.esc(u.key) + '">' +
        '<td><b>' + C.esc(u.name || u.id) + '</b>' + (isn ? ' <span class="pill doing">나</span>' : '') +
        settleRowHtml(u) + '</td>' +
        '<td>' + C.won(s.daily) + '<div class="muted small">' + s.dailyFail + '회 실패</div></td>' +
        '<td>' + C.won(s.weekly) + '<div class="muted small">' + s.weeklyFail + '주 실패</div></td>' +
        '<td class="week-user-total">' + C.won(s.total) + (s.inProg ? '<div class="muted small">진행 중</div>' : '') + '</td></tr>';
    }).join('') : '<tr><td colspan="4"><div class="empty">아직 미션 참여자가 없습니다. 미션 설정 → 미션 참여자 지정에서 참여자를 골라 주세요.</div></td></tr>';
    var settleHead = isCum ? ['일별 미션', '주별 미션', '누적 합계'] : ['일별 미션', '주별 미션', '주간 합계'];
    var settleCard = '<div class="card week-card" id="weekSettleCard">' +
      '<div class="card-head"><div><div class="card-title">🧾 ' + (isCum ? '누적 정산표' : '주간 정산표') + '</div>' +
      '<div class="card-sub">' + C.esc(period.label) + (isThis ? ' · 오늘과 이번 주 주간 미션은 진행 중(미부과)' : (isCum ? ' · 기준일 ' + rep.startDate + ' ~ 오늘(' + C.today() + ') · 연도 구분 없이 전 기간 합산' : ' · 월~일 주 단위 정산')) + '</div></div></div>' +
      '<div class="table-wrap"><table class="tbl week-tbl" id="weekSettleTbl"><thead><tr><th>참여자</th><th>' + settleHead[0] + '</th><th>' + settleHead[1] + '</th><th>' + settleHead[2] + '</th></tr></thead>' +
      '<tbody>' + settleRows + '</tbody>' +
      (rep.users.length ? '<tfoot><tr><td><b>전체 합계</b></td><td id="weekDailyTotal"><b>' + C.won(totDaily) + '</b></td><td id="weekWeeklyTotal"><b>' + C.won(totWeekly) + '</b></td><td id="weekTotalFine" class="week-user-total"><b>' + C.won(totDaily + totWeekly) + '</b></td></tr></tfoot>' : '') +
      '</table></div>' +
      '<div class="foot-note">일별 미션 = 지난 날 실패 일수 × 벌금(오늘은 진행 중, 미부과) · 주별 미션 = 그 주(월~일) 목표 횟수(주 N회) 미달 시 부족 횟수 × 벌금(이번 주는 진행 중, 미부과) · 시작 기준일(' + C.esc(rep.startDate) + ') 이전은 미부과<br>본인 정산은 <b>내 미션</b>의 정산 입력에서 각자 기록하며, 이 화면에는 참여자별 <b>본인 정산 완료 · 미정산분</b>이 표시됩니다<br><b class="late-note-strong">⏰ 자정(23:59) 마감 · 지난 날 뒤늦은 체크는 진도만 반영, 벌금은 부과</b></div>' +
      '</div>';

    var totalHtml = '<div class="card total-fine-card" id="totalFineCard">' +
      '<div class="total-fine-label">' + C.esc(period.label) + ' · ' + (isCum ? '누적 총 정산금' : '주간 총 정산금') + (isThis ? ' <span class="tf-progress">진행 중</span>' : '') + '</div>' +
      '<div class="total-fine" id="totalFine">' + C.won(rep.totalFine) + '</div>' +
      '<div class="total-fine-sub">' + (isCum ? '기준일 ' + rep.startDate + ' ~ 오늘(' + C.today() + ') · ' : '') + '참여자 ' + rep.users.length + '명 · 성공 ' + rep.totalOk + '회 · 실패 ' + rep.totalFail + '회 · 기준일 ' + rep.startDate + '</div>' +
      '<div class="tf-pay-grid" id="totalFinePay">' +
        '<div class="tf-pay-item"><div class="tf-pay-l">본인 정산 완료 (누적)</div><div class="tf-pay-v tf-paid" id="totalFineSettled">' + C.won(settleTotalAll) + '</div></div>' +
        '<div class="tf-pay-item"><div class="tf-pay-l">미정산분 (누적)</div><div class="tf-pay-v tf-unpaid" id="totalFineRemain">' + C.won(settleRemainAll) + '</div></div>' +
      '</div>' +
      '</div>';

    var cards = rep.users.length ? rep.users.map(function (u) {
      var prog = M.mcProgress(u.key);
      var rows = M.DEFS.map(function (d) {
        var m = u.missions[d.k];
        var progTxt = m.inProgress ? '<span class="pill ' + (m.inProgressOk ? 'ok' : 'doing') + '">진행 중' + (m.freq === 'weekly' && m.weeklyTarget > 1 ? ' ' + m.inProgressCount + '/' + m.weeklyTarget : '') + (m.inProgressOk ? ' ✓완료' : '') + '</span>' : '';
        return '<div class="fine-row"><span class="fine-m">' + d.icon + ' ' + d.name + ' <span class="muted small">' + M.freqLabel(m.freq, m.weeklyTarget) + '</span></span>' +
          '<span class="fine-n">성공 <b class="ok-text">' + m.ok + '</b> · 실패 <b>' + m.fail + '</b> ' + progTxt + '</span>' +
          '<span class="fine-amt' + (m.fine > 0 ? ' has' : '') + '">' + C.won(m.fine) + '</span></div>';
      }).join('');
      return '<div class="card fine-card" data-user="' + C.esc(u.key) + '">' +
        '<div class="card-head"><div class="fine-name"><b>' + C.esc(u.name || u.id) + '</b> ' + C.roleBadge(u.role) + '<div class="muted small">성경읽기 ' + prog.done + '/365일 (' + prog.pct + '%)</div></div>' +
        '<div class="fine-total">' + C.won(u.totalFine) + '</div></div>' +
        settleRowHtml(u) +
        rows +
        '<div class="foot-note">총 성공 ' + u.totalOk + ' · 총 실패 ' + u.totalFail + '</div>' +
        '</div>';
    }).join('') : '<div class="card"><div class="empty">아직 미션 참여자가 없습니다. 미션 설정 → 미션 참여자 지정에서 참여자를 골라 주세요.</div></div>';

    /* 누적 주차별 정산 내역 (접기/펼치기) */
    var histUsers = M.participants();
    var histWeeks = weeks.slice(); // 최신 주가 먼저
    if (isCum) histWeeks = histWeeks.filter(function (ws) { return ws >= period.from && ws <= period.to; });
    var histRows = histWeeks.map(function (ws) {
      var r = M.report(M.weekRange(ws));
      var byKey = {}; r.users.forEach(function (u) { byKey[u.key] = u.totalFine; });
      return '<tr data-week="' + ws + '"><td>' + C.fmtShort(ws) + ' ~ ' + C.fmtShort(C.addDays(ws, 6)) + '<div class="muted small">' + M.weekTag(ws) + '</div></td>' +
        histUsers.map(function (u) { return '<td>' + C.won(byKey[u.key] || 0) + '</td>'; }).join('') +
        '<td><b>' + C.won(r.totalFine) + '</b></td></tr>';
    }).join('');
    var histHtml = '<details class="card week-hist-card" id="weekHistoryCard">' +
      '<summary id="weekHistorySummary">📚 누적 주차별 정산 내역 <span class="muted small">' + histWeeks.length + '주 · 월~일</span></summary>' +
      (histUsers.length && histWeeks.length
        ? '<div class="table-wrap"><table class="tbl week-hist-tbl" id="weekHistTbl"><thead><tr><th>주차 (월~일)</th>' +
          histUsers.map(function (u) { return '<th>' + C.esc(u.name || u.id) + '</th>'; }).join('') + '<th>합계</th></tr></thead><tbody>' + histRows + '</tbody></table></div>'
        : '<div class="empty">정산 내역이 없습니다. 시작 기준일과 미션 참여자를 확인해 주세요.</div>') +
      '<div class="foot-note">이번 주(진행 중) 줄은 지나간 날 기준 잠정 금액입니다 · 주는 월요일~일요일 · 시작 기준일(' + C.esc(cfg.startDate) + ')부터</div>' +
      '</details>';

    /* 최근 수행 요약 피드 — 전체 글은 내 미션 탭 조각말씀·감사일기 팝업에서 모아 본다 (역할 분리) */
    var kinds = [['all', '전체'], ['piece', '조각말씀'], ['mcheyne', '성경읽기'], ['thanks', '감사일기'], ['prayer', '기도']];
    var fk = M.feedKind || 'all';
    var feedBtns = '<div class="chip-row">' + kinds.map(function (k) {
      return '<button type="button" class="chip' + (fk === k[0] ? ' active' : '') + '" onclick="TG.missions.setFeed(\'' + k[0] + '\')">' + k[1] + '</button>';
    }).join('') + '</div>';
    var inPeriod = function (d) { return d && d >= period.from && d <= period.to; };
    var items = [];
    var pieceDupMap = M.pieceDupMap();
    var pieceOrderMap = M.entryOrderMap('piece'), thanksOrderMap = M.entryOrderMap('thanks');
    var pieceDayDup = M.dupDayMap('piece'), thanksDayDup = M.dupDayMap('thanks'), todayF = C.today();
    for (var id in C.data.together_mission_piece) {
      var p = C.data.together_mission_piece[id]; if (!p || !inPeriod(p.date)) continue;
      items.push({ kind: 'piece', date: p.date, ts: p.createdAt || 0, user: M.userName(p.userKey), html: '<div class="feed-title">📖 ' + M.entryNoBadge(pieceOrderMap[id]) + C.esc(trunc(p.text, 60)) + M.dupDayBadge(pieceDayDup[id], p.date, todayF) + '</div>' + (p.link ? '<a class="feed-link" href="' + C.esc(/^https?:/.test(p.link) ? p.link : 'https://' + p.link) + '" target="_blank" rel="noopener" title="' + C.esc(p.link) + '">🔗 ' + C.esc(M.linkLabel(p.link, p.linkTitle)) + '</a>' + M.pieceDupBadge(pieceDupMap[id]) : '') });
    }
    for (var tid in C.data.together_mission_thanks) {
      var t = C.data.together_mission_thanks[tid]; if (!t || !inPeriod(t.date)) continue;
      items.push({ kind: 'thanks', date: t.date, ts: t.createdAt || 0, user: M.userName(t.userKey), html: (t.title ? '<div class="feed-title">🙏 ' + M.entryNoBadge(thanksOrderMap[tid]) + C.esc(trunc(t.title, 60)) + M.dupDayBadge(thanksDayDup[tid], t.date, todayF) + '</div>' : '<div class="feed-title">🙏 ' + M.entryNoBadge(thanksOrderMap[tid]) + '감사일기' + M.dupDayBadge(thanksDayDup[tid], t.date, todayF) + '</div>') + (t.text ? '<div class="feed-body">' + C.esc(trunc(t.text, 60)) + '</div>' : '') });
    }
    var mcAll = C.data.together_mission_mcheyne || {};
    for (var uk in mcAll) {
      var daysMap = mcAll[uk] || {};
      for (var dt in daysMap) {
        if (!inPeriod(dt) || !M.mcheyneDayDone(uk, dt)) continue;
        var refs = M.refsOf(dt, uk); if (!refs) continue;
        items.push({ kind: 'mcheyne', date: dt, ts: C.parseYmd(dt).getTime(), user: M.userName(uk), html: '<div class="feed-body">📚 ' + refs.map(function (r) { return C.esc(C.abbrRef(M.refLabel(r))); }).join(' · ') + '</div>' });
      }
    }
    var prAll = C.data.together_mission_prayer || {};
    for (var uk2 in prAll) {
      var pm2 = prAll[uk2] || {};
      for (var dt2 in pm2) {
        if (!inPeriod(dt2)) continue;
        var dayMap = pm2[dt2] || {}; var ks = Object.keys(dayMap).filter(function (k) { return !!dayMap[k] && M.prayerRecDone(dayMap[k]); });   // 1225-102: 완료 기록만
        if (!ks.length) continue;
        var lastTs = 0; ks.forEach(function (k) { lastTs = Math.max(lastTs, dayMap[k].completedAt || 0); });
        items.push({ kind: 'prayer', date: dt2, ts: lastTs, user: M.userName(uk2), html: '<div class="feed-body">⏱ 기도 10분 ' + ks.length + '회 완료' + (ks.length > 1 ? ' · 인정 1회' : '') + '</div>' });
      }
    }
    if (fk !== 'all') items = items.filter(function (x) { return x.kind === fk; });
    items.sort(function (a, b) { return (b.date || '').localeCompare(a.date || '') || (b.ts || 0) - (a.ts || 0); });
    var FEED_MAX = 20;
    var feed = items.length ? items.slice(0, FEED_MAX).map(function (x) {
      return '<div class="feed-item k-' + x.kind + '">' +
        '<div class="feed-meta"><b>' + C.esc(x.user) + '</b> · ' + C.fmtShort(x.date) + '</div>' + x.html + '</div>';
    }).join('') : '<div class="empty">이 기간의 미션 수행 내역이 없습니다.</div>';

    /* 1225-71: 주간 정산표 바로 아래 주간 순위 레이스 (선택 주 기준 · 누적 보기에서는 숨김) */
    var raceCard = isCum ? '' : M.weekRaceHtml(M.periodWeek);

    return '<div class="seg m-period-seg">' + periodBtns + '</div>' + weekPick +
      totalHtml + settleCard + raceCard + cards + histHtml +
      '<div class="criteria card"><div class="sub-title">주간 정산 기준 (월~일)</div><ul class="crit-list">' +
      '<li><b>정산 단위</b>: 매주 월요일~일요일 한 주. 일별 미션과 주별(주 N회) 미션을 모두 합산해 그 주에 정산합니다.</li>' +
      '<li><b>일별 미션</b>: 기준일~어제까지 지나간 날마다 성공/실패 판정, 오늘은 <b>진행 중</b>(벌금 미부과).</li>' +
      '<li><b>주별 미션</b>: 그 주(월~일)에 <b>목표 횟수(주 N회)</b> 이상 서로 다른 날 완료하면 성공. 부족한 횟수만큼 벌금(1회당 벌금). 이번 주는 <b>진행 중</b>(미부과).</li>' +
      '<li><b>마감</b>: 매일 미션은 그날 <b>밤 12시(23:59)</b>, 주 N회 미션은 <b>일요일 밤 12시(23:59)</b> 마감. 지난 날 뒤늦게 체크·등록해도 진도·기록은 남지만 <b>지각</b> 표시와 함께 벌금이 부과됩니다.</li>' +
      '<li><b>성경읽기</b>는 그날 <b>맥체인 4본문</b>과 <b>오늘의 성경</b>(2026-12-28~2027-08-02) 1본문까지 <b>5본문을 모두</b> 읽어야 성공(오늘의 성경이 없는 날은 맥체인 4본문 완료로 성공 · 주 N회 모드에서는 한 주에 목표 횟수만큼 완료 시 성공) · 기도는 10분 타이머 완료 기록이 있으면 성공 · <b>조각말씀·기도·감사일기는 하루에 여러 번 기록해도 인정은 1일 1회</b>(글·기록은 모두 보관).</li>' +
      '<li>벌금 = 실패 횟수 × 미션별 벌금(기본 1,000원) · 시작 기준일(' + rep.startDate + ') 이전은 계산하지 않습니다.</li>' +
      '<li><b>누적 합산</b>: 기준일(' + rep.startDate + ')부터 오늘까지 <b>연도가 바뀌어도</b> 모든 해의 실패·벌금을 합쳐 누적하며, 본인 정산 완료·미정산분도 모든 연도 정산 기록을 합산합니다.</li></ul></div>' +
      '<div class="card feed-card"><div class="card-head"><div class="card-title">📋 최근 수행 요약</div><span class="muted small">' + items.length + '건' + (items.length > FEED_MAX ? ' 중 최근 ' + FEED_MAX + '건' : '') + '</span></div>' + feedBtns + '<div class="feed-list" id="feedList">' + feed + '</div>' +
      '<div class="foot-note">전체 글은 내 미션 탭의 조각말씀·감사일기 팝업에서 볼 수 있습니다 · 정산 금액은 위 정산표 기준입니다.</div></div>';
  };

  /* ---------------- 미션 설정 ---------------- */
  M.renderParticipantsCard = function () {
    var can = M.canEditParticipants();
    var users = C.data.together_users || {}, list = [];
    for (var k in users) {
      var u = users[k]; if (!u || u.deletedAt) continue;
      if (u.status === 'pending' || u.status === 'rejected') continue;
      list.push(Object.assign({ key: k }, u));
    }
    var ord = { owner: 0, admin: 1, officer: 2, member: 3 };
    list.sort(function (a, b) { return (ord[a.role] - ord[b.role]) || String(a.name || '').localeCompare(String(b.name || ''), 'ko'); });
    var map = M.participantMap();
    var configured = M.hasParticipantsSet();
    var rows = list.map(function (u) {
      return '<label class="part-row"><input type="checkbox" class="part-chk" id="part_' + C.esc(u.key) + '" data-user="' + C.esc(u.key) + '"' + (map[u.key] ? ' checked' : '') + (can ? '' : ' disabled') + '>' +
        '<span class="part-name"><b>' + C.esc(u.name || u.id) + '</b> ' + C.roleBadge(u.role) + ' <span class="muted small">@' + C.esc(u.id || '') + '</span></span></label>';
    }).join('');
    return '<div class="card" id="participantsCard">' +
      '<div class="card-head"><div><div class="card-title">🎯 미션 참여자 지정</div><div class="card-sub">' +
      (configured ? '체크된 계정만 미션을 함께 수행하고 전체 현황·벌금에 포함됩니다.' : '아직 참여자 설정 전입니다 — 승인된 오너·관리자·임원이 기본 참여자로 집계됩니다. 저장하면 체크된 계정만 참여합니다.') +
      '</div></div></div>' +
      (can ? '' : '<div class="notice">🔒 미션 참여자 지정은 오너·관리자만 변경할 수 있습니다. 현재 값만 보여 드립니다.</div>') +
      '<div class="part-list">' + (rows || '<div class="empty">승인된 계정이 없습니다.</div>') + '</div>' +
      (can ? '<div class="btn-row"><button type="button" class="btn primary" id="partSaveBtn" onclick="TG.missions.saveParticipants()">참여자 저장</button></div>' : '') +
      '<div class="foot-note">일반 부서원도 체크하면 똑같이 미션을 수행하고 벌금 계산에 포함됩니다. 체크를 풀면 전체 현황·벌금에서 빠집니다.</div>' +
      '</div>';
  };

  /* 1225-84: 미션 설정 — 💳 정산 입금 계좌 카드 (오너·관리자 편집 · 미션 규칙 저장과 분리)
     저장은 together_mission_config/settleAccount 하위 경로만 단독 PUT — 규칙·참여자·벌금·정산 기록은 건드리지 않는다. */
  M.canEditSettleAccount = function () { return M.canEditParticipants(); };
  M.saveSettleAccount = async function () {
    try {
      if (!M.canEditSettleAccount()) throw new Error('정산 입금 계좌는 오너·관리자만 변경할 수 있습니다.');
      var bank = String(C.val('settleBankInput') || '').replace(/\s+/g, ' ').trim();
      var number = String(C.val('settleNumberInput') || '').replace(/\s+/g, '');
      if (!bank) throw new Error('은행명을 입력하세요.');
      if (!number || !/[0-9]/.test(number)) throw new Error('계좌번호를 입력하세요.');
      if (bank.length > 30 || number.length > 30) throw new Error('은행명·계좌번호는 30자 이내로 입력하세요.');
      await C.db.set('together_mission_config/settleAccount', { bank: bank, number: number, updatedAt: Date.now() });
      C.toast('정산 입금 계좌가 저장되었습니다.', 'success');
      return true;
    } catch (e) { if (!e.code) C.toast(e.message || '오류', 'error'); return false; }
  };
  M.renderSettleAccountCard = function () {
    var can = M.canEditSettleAccount();
    var acct = M.getSettleAccount();
    return '<div class="card" id="settleAccountCard">' +
      '<div class="card-head"><div><div class="card-title">💳 정산 입금 계좌</div>' +
      '<div class="card-sub">정산 시 모든 참여자에게 보이는 입금 계좌입니다 · ＋ 정산 입력 팝업 상단에 표시됩니다</div></div></div>' +
      (can
        ? '<div class="form-grid settle-acct-grid">' +
            '<label class="cfg-lab">은행명<input class="input" id="settleBankInput" type="text" maxlength="30" placeholder="카카오뱅크" value="' + C.esc(acct.bank) + '"></label>' +
            '<label class="cfg-lab">계좌번호<input class="input settle-acct-num" id="settleNumberInput" type="text" inputmode="numeric" maxlength="30" placeholder="79797600111" value="' + C.esc(acct.number) + '"></label>' +
          '</div>' +
          '<div class="btn-row"><button type="button" class="btn primary small" id="settleAccountSaveBtn" onclick="TG.missions.saveSettleAccount()">저장</button></div>'
        : '<div class="notice">🔒 정산 입금 계좌 변경은 오너·관리자만 할 수 있습니다. 현재 설정만 보여 드립니다.</div>' +
          '<div class="settle-acct-view" id="settleAccountView"><b>' + C.esc(acct.bank) + '</b> ' + C.esc(acct.number) + '</div>') +
      '<div class="foot-note">정산 시 모든 참여자에게 보이는 입금 계좌입니다. 저장된 값이 없으면 기본값(카카오뱅크 79797600111)이 표시되며, 이 카드의 저장은 미션 규칙·참여자·정산 기록을 바꾸지 않습니다.</div>' +
      '</div>';
  };

  M.renderConfig = function () {
    var isOwner = C.auth.isOwner();
    var can = isOwner;
    var cfg = M.cfg();
    var rows = M.DEFS.map(function (d) {
      var c = cfg[d.k];
      /* 1225-56: 주 목표 횟수 1~7회 — 7회=매일, 1~6회=주 N회(한 주에 서로 다른 날 N회) */
      var selVal = c.freq === 'weekly' ? (c.weeklyTarget >= 7 ? 'daily' : String(c.weeklyTarget)) : 'daily';
      var opts = '';
      for (var n = 1; n <= 6; n++) opts += '<option value="' + n + '"' + (selVal === String(n) ? ' selected' : '') + '>주 ' + n + '회</option>';
      opts += '<option value="daily"' + (selVal === 'daily' ? ' selected' : '') + '>매일 (주 7회)</option>';
      opts += '<option value="weekly" hidden' + (selVal === 'weekly' ? ' selected' : '') + '>주 1회</option>';
      return '<div class="cfg-row" data-mk="' + d.k + '">' +
        '<div class="cfg-name">' + d.icon + ' ' + d.name + '<div class="muted small">' + d.hint + '</div></div>' +
        '<div class="cfg-inputs">' +
        '<label class="cfg-lab">주 목표<select class="input" id="cfgFreq_' + d.k + '"' + (can ? '' : ' disabled') + '>' +
        opts + '</select></label>' +
        '<label class="cfg-lab">벌금(원)<input class="input num" id="cfgFine_' + d.k + '" type="number" min="0" step="100" value="' + c.fine + '"' + (can ? '' : ' disabled') + '></label>' +
        '</div></div>';
    }).join('');
    return '<div class="card">' +
      '<div class="card-head"><div><div class="card-title">⚙️ 미션 설정</div><div class="card-sub">' + (isOwner ? '오너 전용 · 오너가 정한 공통 미션을 모든 참여자에게 동일하게 적용합니다' : '모든 참여자가 같은 공통 미션 설정을 따릅니다') + '</div></div></div>' +
      (isOwner ? '' : '<div class="notice" id="configReadonlyNote">🔒 오너가 정한 공통 미션 기준입니다. 변경은 오너만 가능합니다.</div>') +
      '<div class="cfg-grid">' +
      '<label class="cfg-lab full">시작 기준일 (이 날 이전은 벌금 미부과)<input class="input" id="cfgStart" type="date" value="' + cfg.startDate + '"' + (can ? '' : ' disabled') + '></label>' +
      '<label class="cfg-lab full">조각말씀 기본 링크<input class="input" id="cfgLink" type="url" inputmode="url" placeholder="https://..." value="' + C.esc(cfg.pieceDefaultLink) + '"' + (can ? '' : ' disabled') + '></label>' +
      '</div>' +
      rows +
      (can ? '<div class="btn-row"><button type="button" class="btn primary" id="cfgSaveBtn" onclick="TG.missions.saveConfig()">설정 저장</button></div>' : '') +
      '<div class="foot-note">기본값: 조각말씀 매일(주 7회) · 성경읽기 매일 · 감사일기 주 1회 · 기도 10분 매일, 벌금 각 1,000원. <b>주 1~6회</b>로 바꾸면 한 주(월~일)에 서로 다른 날 그 횟수 이상 기록해야 성공하며, 부족한 횟수만큼 벌금이 붙습니다. 하루에 여러 번 기록해도 미션 인정은 1회입니다.</div>' +
      '</div>' +
      M.renderSettleAccountCard() +
      M.renderParticipantsCard();
  };

  /* DB 쓰기 뒤 미션 화면(요약 카드·열린 시트)을 프레임당 한 번만 다시 그린다 */
  C.onDataChanged = function (sub) {
    var s = String(sub || '');
    /* 1225-89: 나의 기도 제목 변경은 시트 전체를 다시 그리지 않고 각 동작이 직접 DOM을 갱신한다 (타이머·입력 포커스 보호) */
    if (s.indexOf('together_meta/prayer_titles') === 0) return true;
    if (s.indexOf('together_mission_') !== 0) return false;
    C.requestRender(M.refreshViews);
    return true;
  };

  /* 1225-87: 앱이 가려지거나 닫히기 직전에 10분 초과 기도 시간을 한 번 더 동기화(가능하면)
     1225-89: 다시 보이기(visible)·페이지 복원(pageshow)·포커스(focus)·온라인(online) 되면 타이머 재개·재계산 — 타이머는 절대 끊기지 않는다 */
  M.prBindLifecycle = function () {
    if (M._prLifeBound) return;
    M._prLifeBound = true;
    var onForeground = function () {
      try { M.resumeTimer(); } catch (e) {}
      try { M.prTick(); } catch (e) {}
      try { M.mqQueueTick(true); } catch (e2) {}
    };
    try {
      if (typeof document !== 'undefined' && document.addEventListener) {
        document.addEventListener('visibilitychange', function () {
          try {
            /* 1225-102: 숨김·화면 전환 시 현재 경과 시간을 keepalive 로 즉시 동기화(10분 미만 포함 · 실패 시 대기 큐) */
            if (document.visibilityState === 'hidden') M.prSyncElapsed(true, { keepalive: true });
            else onForeground();
          } catch (e) {}
        });
      }
      if (typeof window !== 'undefined' && window.addEventListener) {
        window.addEventListener('beforeunload', function () { try { M.prSyncElapsed(true, { keepalive: true }); } catch (e) {} });
        /* 1225-102: iOS Safari 백그라운드 전환(pagehide) 시에도 keepalive 로 즉시 동기화 */
        window.addEventListener('pagehide', function () { try { M.prSyncElapsed(true, { keepalive: true }); } catch (e) {} });
        window.addEventListener('pageshow', onForeground);
        window.addEventListener('focus', onForeground);
        window.addEventListener('online', onForeground);
      }
      /* 1225-103: 15초 주기로 다른 미션 오프라인 대기 큐를 자동 재전송 */
      if (!M._mqTimer) {
        M._mqTimer = setInterval(function () { try { M.mqQueueTick(false); } catch (e3) {} try { M.ptDayTick(); } catch (e4) {} }, M.MQ_EVERY_MS);
      }
    } catch (e) {}
  };
  M.prBindLifecycle();
})();
