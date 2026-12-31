/* 동행부 앱 — bible-viewer: 개역한글(KRV, 퍼블릭 도메인) 성경 본문 팝업 뷰어
   · 본문 JSON(data/krv/01.json~66.json)은 처음 열 때만 lazy fetch + 메모리/런타임 캐시
   · 맥체인 읽기표 구절(예: 창세기 1, 역대하 27-28, 이사야 9:8-21, 10:1-4)을 파싱해 해당 장·절 표시
   · 스마트 뒤로가기(popstate) 레이어 스택과 호환: 뒤로가기 → 본문 팝업만 닫힘 */
(function () {
  'use strict';
  var C = TG;
  var B = {};
  C.bible = B;

  /* 66권 정경 순서 — mcheyne-data.js의 책 이름 표기와 동일 (요한이서/요한삼서 포함) */
  B.BOOKS = [
    '창세기', '출애굽기', '레위기', '민수기', '신명기', '여호수아', '사사기', '룻기', '사무엘상', '사무엘하',
    '열왕기상', '열왕기하', '역대상', '역대하', '에스라', '느헤미야', '에스더', '욥기', '시편', '잠언',
    '전도서', '아가', '이사야', '예레미야', '예레미야애가', '에스겔', '다니엘', '호세아', '요엘', '아모스',
    '오바댜', '요나', '미가', '나훔', '하박국', '스바냐', '학개', '스가랴', '말라기', '마태복음',
    '마가복음', '누가복음', '요한복음', '사도행전', '로마서', '고린도전서', '고린도후서', '갈라디아서', '에베소서', '빌립보서',
    '골로새서', '데살로니가전서', '데살로니가후서', '디모데전서', '디모데후서', '디도서', '빌레몬서', '히브리서', '야고보서', '베드로전서',
    '베드로후서', '요한일서', '요한이서', '요한삼서', '유다서', '요한계시록'
  ];
  B.TOTAL_CHAPTERS = 1189;
  /* 책별 장 수 (BOOKS 순서, 합계 1189) — 장 이동/전체성경 장 목록의 경계 판정용 */
  B.CHAPTER_COUNTS = [
    50, 40, 27, 36, 34, 24, 21, 4, 31, 24,
    22, 25, 29, 36, 10, 13, 10, 42, 150, 31,
    12, 8, 66, 52, 5, 48, 12, 14, 3, 9,
    1, 4, 7, 3, 3, 3, 2, 14, 4, 28,
    16, 24, 21, 28, 16, 16, 13, 6, 6, 4,
    4, 5, 3, 6, 4, 3, 1, 13, 5, 5,
    3, 5, 1, 1, 1, 22
  ];
  B.chapterCount = function (bi) { return B.CHAPTER_COUNTS[Number(bi) - 1] || 0; };

  function pad2(n) { return (n < 10 ? '0' : '') + n; }

  /* ---------------- 구절 문자열 파싱 ---------------- */
  B.bookIndex = function (name) { return B.BOOKS.indexOf(String(name || '')) + 1; };

  /* "창세기 1", "역대하 27-28", "이사야 9:8-21, 10:1-4", "예레미야 36, 45", "스가랴 12, 13:1" 등 */
  B.parseRef = function (ref) {
    var s = String(ref == null ? '' : ref).trim();
    if (!s) return null;
    var bk = null;
    for (var i = 0; i < B.BOOKS.length; i++) {
      var b = B.BOOKS[i];
      if (s.indexOf(b + ' ') === 0 && (!bk || b.length > bk.length)) bk = b;
    }
    if (!bk) return null;
    var bi = B.bookIndex(bk);
    if (!bi) return null;
    var tail = s.slice(bk.length).trim();
    if (!tail) return null;
    var segs = [];
    var parts = tail.split(',');
    for (var p = 0; p < parts.length; p++) {
      var part = String(parts[p] || '').trim();
      if (!part) continue;
      var m;
      if ((m = /^(\d+)\s*:\s*(\d+)\s*-\s*(\d+)$/.exec(part))) segs.push({ ch: +m[1], from: +m[2], to: +m[3] });
      else if ((m = /^(\d+)\s*:\s*(\d+)$/.exec(part))) segs.push({ ch: +m[1], from: +m[2], to: +m[2] });
      else if ((m = /^(\d+)\s*-\s*(\d+)$/.exec(part))) {
        var a = +m[1], z = +m[2];
        for (var c = a; c <= z; c++) segs.push({ ch: c, from: null, to: null });
      } else if ((m = /^(\d+)$/.exec(part))) segs.push({ ch: +m[1], from: null, to: null });
      else return null;
    }
    if (!segs.length) return null;
    var chapters = [];
    segs.forEach(function (sg) { if (chapters.indexOf(sg.ch) < 0) chapters.push(sg.ch); });
    chapters.sort(function (x, y) { return x - y; });
    var parsed = { ref: s, book: bk, bookIndex: bi, segments: segs, chapters: chapters };
    parsed.title = B.refTitle(parsed);
    return parsed;
  };

  /* 팝업 제목: "창세기 1장" · "역대하 27–28장" · "이사야 9:8–21, 10:1–4" */
  B.refTitle = function (p) {
    if (!p) return '';
    var fullOnly = p.segments.every(function (s) { return s.from == null; });
    if (fullOnly) {
      var chs = p.chapters.slice().sort(function (a, b) { return a - b; });
      var consecutive = chs.every(function (c, i) { return i === 0 || c === chs[i - 1] + 1; });
      if (consecutive) return p.book + ' ' + chs[0] + (chs.length > 1 ? '–' + chs[chs.length - 1] : '') + '장';
      return p.book + ' ' + chs.join(', ') + '장';
    }
    var byCh = {};
    p.segments.forEach(function (s) { (byCh[s.ch] = byCh[s.ch] || []).push(s); });
    var out = p.chapters.slice().sort(function (a, b) { return a - b; }).map(function (ch) {
      var ss = byCh[ch] || [];
      var ranged = ss.filter(function (s) { return s.from != null; });
      if (!ranged.length) return ch + '장';
      return ch + ':' + ranged.map(function (s) { return s.from + (s.to !== s.from ? '–' + s.to : ''); }).join(',');
    });
    return p.book + ' ' + out.join(', ');
  };

  /* 한 구절 참조가 커버하는 '책번호:장' 키 목록 (1독 달성률 계산용) */
  B.chapterKeysOfRef = function (ref) {
    var p = B.parseRef(ref);
    if (!p) return [];
    return p.chapters.map(function (ch) { return p.bookIndex + ':' + ch; });
  };

  /* ---------------- 본문 JSON lazy 로딩 + 캐시 ---------------- */
  B._bookCache = {};
  B._pending = {};
  B.bookUrl = function (n) { return 'data/krv/' + pad2(n) + '.json'; };
  B.loadBook = function (n) {
    n = Number(n);
    if (B._bookCache[n]) return Promise.resolve(B._bookCache[n]);
    if (B._pending[n]) return B._pending[n];
    var url = B.bookUrl(n);
    var p = Promise.resolve().then(function () {
      return window.fetch(url);
    }).then(function (r) {
      if (!r || !r.ok) throw new Error('개역한글 본문을 불러오지 못했습니다. (' + url + ')');
      return r.json();
    }).then(function (j) {
      if (!j || !j.chapters || !j.chapters.length) throw new Error('개역한글 본문 형식이 올바르지 않습니다.');
      B._bookCache[n] = j;
      delete B._pending[n];
      return j;
    }, function (e) {
      delete B._pending[n];
      throw (e && e.message ? e : new Error('개역한글 본문을 불러오지 못했습니다.'));
    });
    B._pending[n] = p;
    return p;
  };

  /* ---------------- 상태 · 열기/닫기 ---------------- */
  /* mode: 'mcheyne'(맥체인 슬롯 기준 읽음 체크) | 'todayBible'(오늘의 성경 날짜 기준 읽음 체크 · 1225-78) | 'all'(전체성경, 체크 숨김)
     viewKind: 'ref'(맥체인 범위) | 'chapter'(단일 장 전체) | 'books' | 'chapters'(전체성경 선택)
     selected/copiedKeys: "책번호:장:절" 키 — 장/책을 이동해도 유지 */
  B.state = {
    open: false, mode: 'mcheyne', ymd: '', idx: 0, parsed: null, fontSize: 0,
    viewKind: 'ref', cur: null, pickerBook: 0, selected: {}, copiedKeys: {}, _returnView: null
  };
  B.fontSize = function () {
    if (!B.state.fontSize) {
      var v = Number(C.lsGet('tg_bible_font', 16));
      if (!v || v < 13 || v > 24) v = 16;
      B.state.fontSize = v;
    }
    return B.state.fontSize;
  };
  B.isOpen = function () { return !!B.state.open; };

  /* ---------------- 팝업 골격 (맥체인/전체성경 공용) ---------------- */
  B._ensurePopup = function () {
    if (B.state.open && C.$('bibleViewer')) return false;
    var old = C.$('bibleViewer');
    if (old && old.parentNode) old.parentNode.removeChild(old);
    var root = C.$('sheetRoot');
    if (!root) { root = document.createElement('div'); root.id = 'sheetRoot'; (document.body || document.documentElement).appendChild(root); }
    var fs = B.fontSize();
    var html = '<div class="sheet-bg bible-bg modal-enter" id="bibleViewer" onclick="if(event.target===this)TG.bible.close()">' +
      '<div class="sheet-box bible-box modal-enter" role="dialog" aria-modal="true" aria-label="개역한글 성경 본문">' +
        '<div class="sheet-head bible-head">' +
          '<div class="sheet-title" id="bibleTitle"></div>' +
          '<div class="bible-tools">' +
            '<button type="button" class="bible-font-btn bible-all-btn" id="bibleAllBtn" onclick="TG.bible.showBooks()" aria-label="전체성경" title="전체성경">📚</button>' +
            '<button type="button" class="bible-font-btn" id="bibleFontDown" onclick="TG.bible.font(-1)" aria-label="글자 작게">A-</button>' +
            '<button type="button" class="bible-font-btn" id="bibleFontUp" onclick="TG.bible.font(1)" aria-label="글자 크게">A+</button>' +
            '<button type="button" class="icon-btn sheet-close" id="bibleCloseBtn" aria-label="닫기" onclick="TG.bible.close()">✕</button>' +
          '</div>' +
        '</div>' +
        '<div class="bible-nav" id="bibleNav">' +
          '<button type="button" class="bible-nav-btn" id="biblePrevBtn" onclick="TG.bible.goPrev()">‹ 이전 장</button>' +
          '<button type="button" class="bible-nav-btn bible-nav-back" id="bibleBackRefBtn" onclick="TG.bible.backToRef()" hidden>↩ 맥체인 본문</button>' +
          '<button type="button" class="bible-nav-btn" id="bibleNextBtn" onclick="TG.bible.goNext()">다음 장 ›</button>' +
        '</div>' +
        '<div class="bible-body-wrap" id="bibleBodyWrap">' +
          '<div class="bible-progress" id="bibleProgress" role="progressbar" aria-label="읽기 진행률" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><div class="bible-progress-fill" id="bibleProgressFill"></div></div>' +
          '<div class="sheet-body bible-body" id="bibleBody" style="font-size:' + fs + 'px"><div class="bible-loading" id="bibleLoading">개역한글 본문을 불러오는 중…</div></div>' +
        '</div>' +
        '<div class="bible-foot">' +
          '<div class="bible-selbar" id="bibleSelBar" hidden>' +
            '<span class="bible-sel-count" id="bibleSelCount">선택 0개</span>' +
            '<button type="button" class="btn primary small bible-sel-copy" id="bibleSelCopyBtn" onclick="TG.bible.copySelected()">복사</button>' +
            '<button type="button" class="btn ghost small bible-sel-clear" id="bibleSelClearBtn" onclick="TG.bible.clearSelection()">해제</button>' +
          '</div>' +
          '<button type="button" class="btn primary block bible-check-btn" id="bibleCheckBtn" onclick="TG.bible.toggleRead()">✓ 이 구절 읽음 체크</button>' +
          '<button type="button" class="btn primary block bible-check-btn" id="bibleFootCloseBtn" onclick="TG.bible.close()" hidden>닫기</button>' +
        '</div>' +
      '</div>' +
    '</div>';
    root.insertAdjacentHTML('beforeend', html);
    /* 1225-69: 본문 스크롤 진행률 바 — 스크롤 리스너는 passive, 갱신은 rAF로 가볍게 */
    var bd = C.$('bibleBody');
    if (bd) bd.addEventListener('scroll', B._onBodyScroll, { passive: true });
    return true;
  };

  B._pushLayer = function () {
    C.pushLayer({
      id: 'bible',
      close: function () { B.close(true); }
    });
  };

  B.openFromMcheyne = function (ymd, idx) {
    var M = C.missions;
    if (!M) return;
    idx = Number(idx) || 0;
    ymd = C.isYmd(ymd) ? ymd : (M.mcDate || C.today());
    var refs = M.refsOf(ymd);
    if (!refs || !refs[idx]) { C.toast('이 날짜에는 맥체인 본문이 없습니다.', 'info'); return; }
    var parsed = B.parseRef(refs[idx]);
    if (!parsed) { C.toast('구절을 해석할 수 없습니다: ' + refs[idx], 'info'); return; }
    if (B.state.open) B.close(true);
    B.state.open = true;
    B.state.mode = 'mcheyne';
    B.state.ymd = ymd;
    B.state.idx = idx;
    B.state.parsed = parsed;
    B.state.viewKind = 'ref';
    B.state.cur = { bookIndex: parsed.bookIndex, ch: parsed.chapters[0] };
    B.state.pickerBook = 0;
    B.state.selected = {};
    B.state.copiedKeys = {};
    B.state._returnView = null;
    var created = B._ensurePopup();
    B.updateTitle();
    B.updateNav();
    B.updateSelBar();
    B.updateCheckBtn();
    if (created) B._pushLayer();
    B.loadAndRender();
  };

  /* 1225-68: 「오늘의 성경」 말씀 버튼 — 해당 책/장을 개역한글 본문 뷰어로 바로 열기.
     1225-78: 맥체인(openFromMcheyne)과 동일하게 하단 읽음 체크 버튼(#bibleCheckBtn)을 표시하고,
     체크는 원래 날짜(ymd)의 _todayBible 을 토글한다(장을 이동해도 ymd·체크 상태 유지). */
  B.openTodayBible = function (ymd) {
    var M = C.missions;
    if (!M || !M.todayBibleOf) { C.toast('오늘의 성경 읽기표를 찾을 수 없습니다.', 'info'); return; }
    ymd = C.isYmd(ymd) ? ymd : (M.mcDate || C.today());
    var item = M.todayBibleOf(ymd);
    if (!item) { C.toast('이 날짜는 오늘의 성경 읽기표에 없습니다.', 'info'); return; }
    if (B.state.open) B.close(true);
    B.state.open = true;
    B.state.mode = 'todayBible';
    B.state.ymd = ymd;
    B.state.idx = 0;
    B.state.parsed = null;
    B.state.viewKind = 'chapter';
    B.state.cur = { bookIndex: item.bookNum, ch: item.chapter };
    B.state.pickerBook = 0;
    B.state.selected = {};
    B.state.copiedKeys = {};
    B.state._returnView = null;
    var created = B._ensurePopup();
    B.updateSelBar();
    B.updateCheckBtn();
    if (created) B._pushLayer();
    B.showChapter(item.bookNum, item.chapter);
  };

  /* 전체성경 모드로 열기 — 마지막 위치(없으면 창세기 1장)부터. 읽음 체크는 숨기고 닫기 버튼 표시.
     이미 팝업이 열려 있으면 현재 위치/맥체인 슬롯을 잃지 않게 책 목록만 연다. */
  B.openAll = function () {
    if (B.state.open) { B.showBooks(); return; }
    var last = C.lsGet('tg_bible_last', null);
    var bi = 1, ch = 1;
    if (last && B.BOOKS[Number(last.bi) - 1] && Number(last.ch) >= 1 && Number(last.ch) <= B.chapterCount(last.bi)) {
      bi = Number(last.bi); ch = Number(last.ch);
    }
    B.state.open = true;
    B.state.mode = 'all';
    B.state.ymd = '';
    B.state.idx = 0;
    B.state.parsed = null;
    B.state.viewKind = 'chapter';
    B.state.cur = { bookIndex: bi, ch: ch };
    B.state.pickerBook = 0;
    B.state.selected = {};
    B.state.copiedKeys = {};
    B.state._returnView = null;
    var created = B._ensurePopup();
    B.updateSelBar();
    B.updateCheckBtn();
    if (created) B._pushLayer();
    B.showChapter(bi, ch);
  };

  /* ---------------- 제목 · 장 이동 ---------------- */
  B.chapterLabel = function (bi, ch) { return (B.BOOKS[Number(bi) - 1] || '') + ' ' + ch + '장'; };

  B.updateTitle = function () {
    var el = C.$('bibleTitle');
    if (!el) return;
    var st = B.state, title = '', sub = '개역한글';
    if (st.viewKind === 'books') { title = '전체성경'; sub = '개역한글 · 책을 선택하세요'; }
    else if (st.viewKind === 'chapters') { title = B.BOOKS[st.pickerBook - 1] || '전체성경'; sub = '개역한글 · 장을 선택하세요'; }
    else if (st.viewKind === 'chapter' && st.cur) {
      title = B.chapterLabel(st.cur.bookIndex, st.cur.ch);
      sub = '개역한글 · ' + (st.mode === 'all' ? '전체성경' : (st.mode === 'todayBible' ? '오늘의 성경' : C.fmtDay(st.ymd)));
    } else if (st.parsed) { title = st.parsed.title; sub = '개역한글 · ' + C.fmtDay(st.ymd); }
    el.innerHTML = C.esc(title) + '<span class="sheet-sub">' + C.esc(sub) + '</span>';
  };

  /* 이전/다음 장 대상 {bookIndex, ch} 또는 null(성경 처음/끝).
     맥체인 범위에서는 범위 앞뒤 장으로, 부분 절로 시작/끝나면 그 장 전체로 넘어간다. */
  B._navTargets = function () {
    var st = B.state;
    function before(bi, ch) {
      if (ch > 1) return { bookIndex: bi, ch: ch - 1 };
      if (bi > 1) return { bookIndex: bi - 1, ch: B.chapterCount(bi - 1) };
      return null;
    }
    function after(bi, ch) {
      if (ch < B.chapterCount(bi)) return { bookIndex: bi, ch: ch + 1 };
      if (bi < B.BOOKS.length) return { bookIndex: bi + 1, ch: 1 };
      return null;
    }
    if (st.viewKind === 'chapter' && st.cur) {
      return { prev: before(st.cur.bookIndex, st.cur.ch), next: after(st.cur.bookIndex, st.cur.ch) };
    }
    if (st.viewKind === 'ref' && st.parsed) {
      var p = st.parsed, firstCh = p.chapters[0], lastCh = p.chapters[p.chapters.length - 1];
      var firstSeg = null, lastSeg = null;
      p.segments.forEach(function (s) {
        if (s.ch === firstCh && (!firstSeg || (s.from != null && (firstSeg.from == null || s.from < firstSeg.from)))) firstSeg = s;
        if (s.ch === lastCh && (!lastSeg || (s.to != null && (lastSeg.to == null || s.to > lastSeg.to)))) lastSeg = s;
      });
      var prev = (firstSeg && firstSeg.from != null && firstSeg.from > 1)
        ? { bookIndex: p.bookIndex, ch: firstCh } : before(p.bookIndex, firstCh);
      var nextFull = !!(lastSeg && lastSeg.to != null);
      if (nextFull && lastSeg.from === 1) {
        var cached = B._bookCache[p.bookIndex];
        var verses = cached && cached.chapters && cached.chapters[lastCh - 1];
        if (verses && lastSeg.to >= verses.length) nextFull = false;
      }
      var next = nextFull ? { bookIndex: p.bookIndex, ch: lastCh } : after(p.bookIndex, lastCh);
      return { prev: prev, next: next };
    }
    return { prev: null, next: null };
  };

  B.updateNav = function () {
    var st = B.state;
    var nav = C.$('bibleNav');
    if (nav) nav.hidden = (st.viewKind === 'books' || st.viewKind === 'chapters');
    var t = B._navTargets();
    var prevBtn = C.$('biblePrevBtn'), nextBtn = C.$('bibleNextBtn'), backBtn = C.$('bibleBackRefBtn');
    if (prevBtn) {
      prevBtn.disabled = !t.prev;
      prevBtn.title = t.prev ? B.chapterLabel(t.prev.bookIndex, t.prev.ch) : '첫 장입니다';
      try { prevBtn.setAttribute('aria-label', t.prev ? ('이전 장: ' + B.chapterLabel(t.prev.bookIndex, t.prev.ch)) : '이전 장 없음'); } catch (e) {}
    }
    if (nextBtn) {
      nextBtn.disabled = !t.next;
      nextBtn.title = t.next ? B.chapterLabel(t.next.bookIndex, t.next.ch) : '마지막 장입니다';
      try { nextBtn.setAttribute('aria-label', t.next ? ('다음 장: ' + B.chapterLabel(t.next.bookIndex, t.next.ch)) : '다음 장 없음'); } catch (e) {}
    }
    if (backBtn) backBtn.hidden = !(st.mode === 'mcheyne' && st.parsed && st.viewKind !== 'ref');
  };

  B.goPrev = function () {
    var t = B._navTargets().prev;
    if (!t) { C.toast('첫 장입니다.', 'info'); return Promise.resolve(false); }
    return B.showChapter(t.bookIndex, t.ch);
  };
  B.goNext = function () {
    var t = B._navTargets().next;
    if (!t) { C.toast('마지막 장입니다.', 'info'); return Promise.resolve(false); }
    return B.showChapter(t.bookIndex, t.ch);
  };
  /* 이동/전체성경에서 원래 맥체인 범위로 복귀 (읽음 체크는 원래 슬롯 기준 그대로) */
  B.backToRef = function () {
    if (B.state.mode !== 'mcheyne' || !B.state.parsed) return;
    B.state._returnView = null;
    B.loadAndRender();
  };

  B._setBody = function (html) {
    var body = C.$('bibleBody');
    if (!body) return null;
    body.innerHTML = html;
    try { body.scrollTop = 0; } catch (e) {}
    B.resetProgress();
    B.updateProgress();
    return body;
  };
  /* ---------------- 1225-69: 좌측 세로 읽기 진행률 바 ---------------- */
  B._progressRaf = 0;
  B._onBodyScroll = function () {
    if (B._progressRaf) return;
    var raf = window.requestAnimationFrame || function (fn) { return setTimeout(fn, 16); };
    B._progressRaf = raf(function () { B._progressRaf = 0; B.updateProgress(); });
  };
  /* 장/본문을 새로 열 때 0%로 초기화 */
  B.resetProgress = function () {
    var fill = C.$('bibleProgressFill'), bar = C.$('bibleProgress');
    if (fill) fill.style.height = '0%';
    if (bar) { bar.setAttribute('aria-valuenow', '0'); bar.classList.toggle('tb', B.state.mode === 'todayBible'); }
  };
  /* scrollTop / (scrollHeight - clientHeight) → 0~100%. 한 화면에 다 들어오면 100% */
  B.updateProgress = function () {
    var body = C.$('bibleBody'), fill = C.$('bibleProgressFill'), bar = C.$('bibleProgress');
    if (!body || !fill) return 0;
    if (bar) bar.classList.toggle('tb', B.state.mode === 'todayBible');
    if (body.querySelector && body.querySelector('.bible-loading, .bible-error')) {
      fill.style.height = '0%';
      if (bar) bar.setAttribute('aria-valuenow', '0');
      return 0;
    }
    var max = (body.scrollHeight || 0) - (body.clientHeight || 0);
    var pct = max <= 1 ? 100 : Math.max(0, Math.min(100, (body.scrollTop || 0) / max * 100));
    fill.style.height = pct.toFixed(1) + '%';
    if (bar) bar.setAttribute('aria-valuenow', String(Math.round(pct)));
    return pct;
  };
  B._errorHtml = function (e) {
    return '<div class="empty bible-error" id="bibleError">' + C.esc(e && e.message ? e.message : '본문을 불러오지 못했습니다.') +
      '<br><button type="button" class="btn ghost small" id="bibleRetryBtn" onclick="TG.bible.retryLoad()">다시 시도</button></div>';
  };
  B.retryLoad = function () {
    var st = B.state;
    if (st.viewKind === 'chapter' && st.cur) return B.showChapter(st.cur.bookIndex, st.cur.ch);
    if (st.viewKind === 'books') return B.showBooks();
    if (st.viewKind === 'chapters') return B.showChapters(st.pickerBook);
    return B.loadAndRender();
  };

  /* 단일 장 전체 표시 (책 경계 이동/전체성경 선택 공용) */
  B.showChapter = function (bi, ch) {
    bi = Number(bi); ch = Number(ch);
    if (!B.state.open || !B.BOOKS[bi - 1] || !(ch >= 1) || ch > B.chapterCount(bi)) {
      if (B.state.open) C.toast('해당 장을 찾을 수 없습니다.', 'info');
      return Promise.resolve(false);
    }
    var st = B.state;
    st.viewKind = 'chapter';
    st.cur = { bookIndex: bi, ch: ch };
    st._returnView = null;
    C.lsSet('tg_bible_last', { bi: bi, ch: ch });
    B.updateTitle();
    B.updateNav();
    var token = ++B._req || (B._req = 1);
    if (!B._bookCache[bi]) B._setBody('<div class="bible-loading" id="bibleLoading">개역한글 본문을 불러오는 중…</div>');
    return B.loadBook(bi).then(function (book) {
      if (!B.state.open || B._req !== token) return false;
      var parsed = {
        ref: B.chapterLabel(bi, ch), book: B.BOOKS[bi - 1], bookIndex: bi,
        segments: [{ ch: ch, from: null, to: null }], chapters: [ch]
      };
      B._setBody(B.versesHtml(parsed, book));
      return true;
    }, function (e) {
      if (!B.state.open || B._req !== token) return false;
      B._setBody(B._errorHtml(e));
      return false;
    });
  };

  /* ---------------- 전체성경 책/장 선택 ---------------- */
  B._pickerHeadHtml = function () {
    var st = B.state;
    var html = '<div class="bible-picker-head">' +
      '<button type="button" class="btn ghost small" id="biblePickerBackBtn" onclick="TG.bible.backFromPicker()">‹ 뒤로</button>';
    if (st.mode === 'mcheyne' && st.parsed && st._returnView && st._returnView.viewKind !== 'ref') {
      html += '<button type="button" class="btn ghost small" id="biblePickerRefBtn" onclick="TG.bible.backToRef()">↩ 맥체인 본문</button>';
    }
    return html + '</div>';
  };

  B.showBooks = function () {
    var st = B.state;
    if (!st.open) return;
    if (st.viewKind !== 'books' && st.viewKind !== 'chapters') {
      st._returnView = { viewKind: st.viewKind, cur: st.cur ? { bookIndex: st.cur.bookIndex, ch: st.cur.ch } : null };
    }
    st.viewKind = 'books';
    ++B._req || (B._req = 1);
    B.updateTitle();
    B.updateNav();
    var btns = B.BOOKS.map(function (name, i) {
      var bi = i + 1;
      var cur = st.cur && st.cur.bookIndex === bi && st._returnView && st._returnView.viewKind === 'chapter';
      return '<button type="button" class="bible-book-btn' + (cur ? ' cur' : '') + '" data-book="' + bi +
        '" onclick="TG.bible.showChapters(' + bi + ')">' + C.esc(name) + '</button>';
    });
    B._setBody(B._pickerHeadHtml() + '<div class="bible-book-grid" id="bibleBookGrid">' + btns.join('') + '</div>');
  };

  B.showChapters = function (bi) {
    var st = B.state;
    bi = Number(bi);
    if (!st.open || !B.BOOKS[bi - 1]) return;
    if (st.viewKind !== 'books' && st.viewKind !== 'chapters') {
      st._returnView = { viewKind: st.viewKind, cur: st.cur ? { bookIndex: st.cur.bookIndex, ch: st.cur.ch } : null };
    }
    st.viewKind = 'chapters';
    st.pickerBook = bi;
    ++B._req || (B._req = 1);
    B.updateTitle();
    B.updateNav();
    var btns = [];
    for (var ch = 1; ch <= B.chapterCount(bi); ch++) {
      var cur = st.cur && st.cur.bookIndex === bi && st.cur.ch === ch &&
        st._returnView && st._returnView.viewKind === 'chapter';
      btns.push('<button type="button" class="bible-ch-btn' + (cur ? ' cur' : '') + '" data-ch="' + ch +
        '" onclick="TG.bible.showChapter(' + bi + ',' + ch + ')">' + ch + '</button>');
    }
    B._setBody(B._pickerHeadHtml() + '<div class="bible-ch-grid" id="bibleChapterGrid">' + btns.join('') + '</div>');
  };

  /* 선택 화면에서 뒤로: 장 목록 → 책 목록 → 들어오기 전 본문(범위/장) */
  B.backFromPicker = function () {
    var st = B.state;
    if (st.viewKind === 'chapters') { B.showBooks(); return; }
    var back = st._returnView;
    st._returnView = null;
    if (back && back.viewKind === 'chapter' && back.cur) { B.showChapter(back.cur.bookIndex, back.cur.ch); return; }
    if (back && back.viewKind === 'ref' && st.parsed) { B.loadAndRender(); return; }
    if (st.mode === 'mcheyne' && st.parsed) { B.loadAndRender(); return; }
    if (st.cur) { B.showChapter(st.cur.bookIndex, st.cur.ch); return; }
    B.close();
  };

  /* 맥체인 범위 본문 표시 (복귀/다시 시도 공용) */
  B.loadAndRender = function () {
    var p = B.state.parsed;
    if (!p) return Promise.resolve(false);
    B.state.viewKind = 'ref';
    B.state.cur = { bookIndex: p.bookIndex, ch: p.chapters[0] };
    B.updateTitle();
    B.updateNav();
    var token = ++B._req || (B._req = 1);
    if (!B._bookCache[p.bookIndex]) B._setBody('<div class="bible-loading" id="bibleLoading">개역한글 본문을 불러오는 중…</div>');
    return B.loadBook(p.bookIndex).then(function (book) {
      if (!B.state.open || B._req !== token) return false;
      B._setBody(B.versesHtml(p, book));
      B.updateNav();
      return true;
    }, function (e) {
      if (!B.state.open || B._req !== token) return false;
      B._setBody(B._errorHtml(e));
      return false;
    });
  };

  B.versesHtml = function (p, book) {
    var out = [];
    p.chapters.forEach(function (ch) {
      var verses = (book && book.chapters && book.chapters[ch - 1]) || [];
      var segs = p.segments.filter(function (s) { return s.ch === ch; });
      var full = segs.some(function (s) { return s.from == null; });
      var rows = [];
      for (var v = 1; v <= verses.length; v++) {
        if (!full) {
          var inRange = segs.some(function (s) { return s.from != null && v >= s.from && v <= s.to; });
          if (!inRange) continue;
        }
        var key = B.selKey(p.bookIndex, ch, v);
        var sel = !!B.state.selected[key];
        var cls = 'bible-v' + (sel ? ' selected' : '') + (B.state.copiedKeys[key] ? ' copied' : '');
        rows.push('<div class="' + cls + '" data-book="' + p.bookIndex + '" data-ch="' + ch + '" data-v="' + v + '" role="button" tabindex="0" aria-pressed="' + (sel ? 'true' : 'false') + '" onclick="TG.bible.onVerseTap(this)" onkeydown="if(event.key===\'Enter\'||event.key===\' \'){event.preventDefault();TG.bible.onVerseTap(this);}"><span class="bible-vnum">' + v + '</span><span class="bible-vtext">' + C.esc(verses[v - 1]) + '</span></div>');
      }
      if (!rows.length) rows.push('<div class="empty">본문을 찾을 수 없습니다.</div>');
      out.push('<section class="bible-chapter" data-ch="' + ch + '">' +
        '<h3 class="bible-ch-title">' + C.esc(p.book) + ' ' + ch + '장</h3>' +
        '<div class="bible-verses">' + rows.join('') + '</div></section>');
    });
    return out.join('');
  };

  /* 글자 크기 A- / A+ */
  B.font = function (delta) {
    var cur = B.fontSize();
    var next = cur + (delta > 0 ? 1 : -1);
    if (next < 13) next = 13;
    if (next > 24) next = 24;
    B.state.fontSize = next;
    C.lsSet('tg_bible_font', next);
    var body = C.$('bibleBody');
    if (body) {
      body.style.fontSize = next + 'px';
      /* 1225-69: 글자 크기가 바뀌면 본문 높이·진행률도 다시 계산 */
      B.updateProgress();
      B._onBodyScroll();
    }
    return next;
  };

  B.updateCheckBtn = function () {
    if (!B.state.open) return;
    var btn = C.$('bibleCheckBtn');
    var closeBtn = C.$('bibleFootCloseBtn');
    /* 1225-78: 읽음 체크 버튼은 맥체인 슬롯 모드('mcheyne')와 오늘의 성경 모드('todayBible')에서 표시 —
       전체성경('all') 보기만 숨기고 닫기 버튼 (1225-68: 오늘의 성경 숨김 → 1225-78 맥체인과 동일하게 표시) */
    var readOnly = !(B.state.mode === 'mcheyne' || B.state.mode === 'todayBible');
    if (btn) btn.hidden = readOnly;
    if (closeBtn) closeBtn.hidden = !readOnly;
    if (readOnly || !btn) return;
    var me = C.auth.me();
    var M = C.missions;
    /* 1225-56: 내일(미래 날짜) 맥체인은 아직 체크할 수 없게 잠금 — 자정(00:00)이 지나면 열린다 (1225-78: 오늘의 성경도 동일) */
    var future = !!(M && M.isMcFuture && M.isMcFuture(B.state.ymd));
    if (future) {
      btn.disabled = true;
      btn.classList.add('locked');
      btn.classList.remove('done');
      btn.textContent = '🔒 ' + (M.MC_FUTURE_MSG || '내일(00:00 이후)부터 체크할 수 있어요');
      try { btn.setAttribute('aria-pressed', 'false'); btn.setAttribute('aria-disabled', 'true'); } catch (e) {}
      return;
    }
    /* 1225-96: 지난 날짜는 말씀 읽기만 — 읽음 체크는 잠금 (뷰어에서도 쓰기 0건) */
    var past = !!(M && M.isMcPast && M.isMcPast(B.state.ymd));
    if (past) {
      btn.disabled = true;
      btn.classList.add('locked');
      btn.classList.remove('done');
      btn.textContent = '🔒 ' + (M.MC_PAST_MSG || '지난 날짜는 완료 체크할 수 없어요');
      try { btn.setAttribute('aria-pressed', 'false'); btn.setAttribute('aria-disabled', 'true'); } catch (e) {}
      return;
    }
    btn.disabled = false;
    btn.classList.remove('locked');
    try { btn.removeAttribute('aria-disabled'); } catch (e) {}
    var done = false;
    if (me && M) {
      if (B.state.mode === 'todayBible') { if (M.todayBibleState) done = !!M.todayBibleState(me.key, B.state.ymd); }
      else if (M.mcheyneState) done = !!M.mcheyneState(me.key, B.state.ymd)[B.state.idx];
    }
    btn.textContent = done ? '읽음 완료 ✓' : '✓ 이 구절 읽음 체크';
    btn.classList.toggle('done', done);
    try { btn.setAttribute('aria-pressed', done ? 'true' : 'false'); } catch (e) {}
  };

  /* ---------------- 구절 선택 → 복사 (1225-83: "책장:절" + 줄바꿈 + 본문, 여러 구절은 빈 줄로 구분) ---------------- */
  B.selKey = function (bi, ch, v) { return Number(bi) + ':' + Number(ch) + ':' + Number(v); };
  B.verseRefLabel = function (ch, v, bookName) {
    var book = bookName || (B.state.parsed ? B.state.parsed.book : '');
    return book ? (book + ch + ':' + v) : (ch + ':' + v);
  };
  B.verseCopyText = function (ch, v, text, bookName) {
    return B.verseRefLabel(ch, v, bookName) + '\n' + String(text == null ? '' : text).trim();
  };
  B.selectedList = function () {
    return Object.keys(B.state.selected).map(function (k) { return B.state.selected[k]; })
      .sort(function (a, b) { return a.bookIndex - b.bookIndex || a.ch - b.ch || a.v - b.v; });
  };
  B.updateSelBar = function () {
    var n = Object.keys(B.state.selected).length;
    var bar = C.$('bibleSelBar'), count = C.$('bibleSelCount');
    if (bar) bar.hidden = n === 0;
    if (count) count.textContent = '선택 ' + n + '개';
    return n;
  };
  /* 화면에 보이는 구절 요소들의 selected/copied 표시를 상태와 맞춤 */
  B._syncVerseEls = function () {
    var body = C.$('bibleBody');
    if (!body || !body.querySelectorAll) return;
    var els;
    try { els = body.querySelectorAll('.bible-v'); } catch (e) { return; }
    Array.prototype.forEach.call(els, function (el) {
      var bi = Number(el.getAttribute('data-book')) || (B.state.parsed ? B.state.parsed.bookIndex : 0);
      var key = B.selKey(bi, el.getAttribute('data-ch'), el.getAttribute('data-v'));
      var sel = !!B.state.selected[key];
      el.classList.toggle('selected', sel);
      el.classList.toggle('copied', !!B.state.copiedKeys[key]);
      try { el.setAttribute('aria-pressed', sel ? 'true' : 'false'); } catch (e) {}
    });
  };
  B.clearSelection = function () {
    B.state.selected = {};
    B._syncVerseEls();
    B.updateSelBar();
  };
  B._copyFallback = function (text) {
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
  B.copyText = function (text) {
    return new Promise(function (resolve) {
      var done = false;
      function fin(ok) { if (done) return; done = true; resolve(!!ok); }
      try {
        if (window.navigator && navigator.clipboard && navigator.clipboard.writeText) {
          var pr = navigator.clipboard.writeText(text);
          if (pr && pr.then) { pr.then(function () { fin(true); }, function () { fin(B._copyFallback(text)); }); return; }
          fin(true); return;
        }
      } catch (e) {}
      fin(B._copyFallback(text));
    });
  };
  /* 구절 탭 = 선택/해제 토글 (복사는 하단 선택 바에서) */
  B.onVerseTap = function (el) {
    if (!el || !B.state.open) return Promise.resolve(false);
    var ch = Number(el.getAttribute('data-ch')), v = Number(el.getAttribute('data-v'));
    var bi = Number(el.getAttribute('data-book')) ||
      (B.state.viewKind === 'chapter' && B.state.cur ? B.state.cur.bookIndex : 0) ||
      (B.state.parsed ? B.state.parsed.bookIndex : 0);
    if (!bi || !ch || !v) return Promise.resolve(false);
    var key = B.selKey(bi, ch, v);
    var nowSel;
    if (B.state.selected[key]) {
      delete B.state.selected[key];
      nowSel = false;
    } else {
      var vt = el.querySelector ? el.querySelector('.bible-vtext') : null;
      B.state.selected[key] = {
        bookIndex: bi, book: B.BOOKS[bi - 1] || '', ch: ch, v: v,
        text: vt ? String(vt.textContent || '') : ''
      };
      nowSel = true;
    }
    delete B.state.copiedKeys[key];
    el.classList.toggle('selected', nowSel);
    el.classList.remove('copied');
    try { el.setAttribute('aria-pressed', nowSel ? 'true' : 'false'); } catch (e) {}
    B.updateSelBar();
    return Promise.resolve(nowSel);
  };
  /* 선택 구절을 책·장·절 순으로 정렬해 복사. 성공하면 선택 해제 + copied 표시 잠깐 유지 */
  B.copySelected = function () {
    var list = B.selectedList();
    if (!list.length) { C.toast('복사할 구절을 먼저 선택해 주세요.', 'info'); return Promise.resolve(false); }
    var text = list.map(function (s) { return B.verseCopyText(s.ch, s.v, s.text, s.book); }).join('\n\n');
    return B.copyText(text).then(function (ok) {
      if (!ok) {
        C.toast('복사가 안 됐어요. 길게 눌러 직접 복사해 주세요.', 'info');
        return false;
      }
      B.state.copiedKeys = {};
      list.forEach(function (s) { B.state.copiedKeys[B.selKey(s.bookIndex, s.ch, s.v)] = true; });
      B.state.selected = {};
      B._syncVerseEls();
      B.updateSelBar();
      setTimeout(function () {
        B.state.copiedKeys = {};
        if (B.state.open) B._syncVerseEls();
      }, 1200);
      C.toast(list.length === 1
        ? '복사했어요: ' + B.verseRefLabel(list[0].ch, list[0].v, list[0].book)
        : '복사했어요: ' + list.length + '개 구절', 'success');
      return true;
    });
  };

  /* 1225-78: 오늘의 성경 모드 하단 읽음 체크 — 해당 날짜(B.state.ymd)의 _todayBible 토글.
     1225-97: 체크(미완료 → 완료)가 저장되면 말씀 팝업을 자동으로 닫는다(실패·잠금이면 유지) ·
     이미 완료된 상태에서 누르면 M.toggleTodayBible 이 인앱 확인 팝업(취소/해제)을 띄우고, 해제를 누르면 팝업을 닫는다.
     1225-74 지각·벌금 판정은 M.toggleTodayBible → toggleTodayBibleAt 경로를 그대로 탄다(메타 저장·지각 토스트·카드/진행률 동기화). */
  B._toggleTodayRead = function () {
    var me = C.auth.me(); if (!me) return Promise.resolve(false);
    var M = C.missions;
    var ymd = B.state.ymd;
    if (!M || !M.todayBibleOf || !M.toggleTodayBible || !M.todayBibleOf(ymd)) { C.toast('이 날짜는 오늘의 성경 읽기표에 없습니다.', 'info'); return Promise.resolve(false); }
    if (M.isMcFuture && M.isMcFuture(ymd)) {
      C.toast(M.MC_FUTURE_MSG || '내일(00:00 이후)부터 체크할 수 있어요', 'info');
      B.updateCheckBtn();
      return Promise.resolve(false);
    }
    if (M.isMcPast && M.isMcPast(ymd)) {   /* 1225-96: 지난 날짜 체크 잠금 */
      C.toast(M.MC_PAST_MSG || '지난 날짜는 완료 체크할 수 없어요', 'info');
      B.updateCheckBtn();
      return Promise.resolve(false);
    }
    var p;
    try { p = M.toggleTodayBible(ymd); } // 낙관적 로컬 반영은 이 호출 안에서 동기(0ms)로 끝난다 (지각 토스트·뒤쪽 카드 동기화 포함)
    catch (e) { C.toast(e.message || '오류', 'error'); return Promise.resolve(false); }
    B.updateCheckBtn();
    return Promise.resolve(p).then(function (on) {
      if (B.state.open) B.updateCheckBtn();
      if (M.refreshViews) { try { M.refreshViews(); } catch (e) {} }
      C._renderedVersion = C.dataVersion;
      /* 1225-97: 완료 체크가 실제로 저장된 뒤에만 말씀 팝업을 닫는다 (확인 팝업·잠금·오류로 실패하면 열어 둠) */
      if (on === true && B.state.open) B.close();
      return !!on;
    }, function (e) {
      if (!e.code) C.toast(e.message || '오류', 'error');
      if (B.state.open) B.updateCheckBtn();
      return false;
    });
  };

  /* 1225-97: 맥체인 본문 읽음 체크/해제 실행 — 저장이 끝나면 말씀 팝업을 닫는다 (실패 시 유지) */
  B._toggleMcheyneRead = function (ymd, idx, was) {
    var me = C.auth.me(); var M = C.missions;
    if (!me || !M) return Promise.resolve(false);
    var p;
    try { p = M.toggleMcheyne(ymd, idx); } // 낙관적 로컬 반영은 이 호출 안에서 동기(0ms)로 끝난다
    catch (e) { C.toast(e.message || '오류', 'error'); return Promise.resolve(false); }
    return Promise.resolve(p).then(function () {
      if (!was && M.isLateFor('mcheyne', ymd)) {
        C.toast('읽음 기록 완료 (자정 이후 지각 체크 · 벌금은 부과됩니다)', 'info');
      }
      if (M.refreshViews) { try { M.refreshViews(); } catch (e) {} }
      C._renderedVersion = C.dataVersion;
      if (B.state.open) B.close();
      return true;
    }, function (e) {
      if (!e.code) C.toast(e.message || '오류', 'error');
      if (B.state.open) B.updateCheckBtn();
      return false;
    });
  };

  B.toggleRead = function () {
    if (!B.state.open) return Promise.resolve(false);
    if (B.state.mode === 'todayBible') return B._toggleTodayRead();
    if (B.state.mode !== 'mcheyne') return Promise.resolve(false);
    var me = C.auth.me(); if (!me) return Promise.resolve(false);
    var M = C.missions;
    var ymd = B.state.ymd, idx = B.state.idx;
    if (!M || !M.refsOf || !M.refsOf(ymd)) { C.toast('이 날짜는 맥체인 읽기표에 없습니다.', 'info'); return Promise.resolve(false); }
    if (M.isMcFuture && M.isMcFuture(ymd)) {
      C.toast(M.MC_FUTURE_MSG || '내일(00:00 이후)부터 체크할 수 있어요', 'info');
      B.updateCheckBtn();
      return Promise.resolve(false);
    }
    if (M.isMcPast && M.isMcPast(ymd)) {   /* 1225-96: 지난 날짜 체크 잠금 */
      C.toast(M.MC_PAST_MSG || '지난 날짜는 완료 체크할 수 없어요', 'info');
      B.updateCheckBtn();
      return Promise.resolve(false);
    }
    var was = !!M.mcheyneState(me.key, ymd)[idx];
    /* 1225-97: 이미 완료된 본문을 해제할 때는 항상 인앱 확인 팝업(취소/해제) — 취소하면 체크 유지·쓰기 0 */
    if (was) {
      var refs = M.refsOf(ymd, me.key) || [];
      var rLabel = refs[idx] && M.refLabel ? M.refLabel(refs[idx]) : '';
      C.confirmBox((rLabel ? '「' + rLabel + '」 ' : '') + '읽음 체크를 해제할까요?', function () { B._toggleMcheyneRead(ymd, idx, was); }, { title: '읽음 체크 해제', ok: '해제' });
      return Promise.resolve(false);
    }
    return B._toggleMcheyneRead(ymd, idx, was);
  };

  B.close = function (immediate) {
    if (!B.state.open) return;
    var layer = C.dropLayer ? C.dropLayer('bible') : null;
    if (layer && C._releaseHistory) C._releaseHistory(layer);
    B.state.open = false;
    B.state.parsed = null;
    B.state.mode = 'mcheyne';
    B.state.viewKind = 'ref';
    B.state.cur = null;
    B.state.pickerBook = 0;
    B.state.selected = {};
    B.state.copiedKeys = {};
    B.state._returnView = null;
    /* 1225-69: 진행률 바 rAF·스크롤 리스너 정리 */
    if (B._progressRaf) {
      try { (window.cancelAnimationFrame || clearTimeout)(B._progressRaf); } catch (e) {}
      B._progressRaf = 0;
    }
    var pb = C.$('bibleBody');
    if (pb) { try { pb.removeEventListener('scroll', B._onBodyScroll); } catch (e) {} }
    var el = C.$('bibleViewer');
    if (el && el.parentNode) {
      if (!immediate) {
        el.classList.remove('modal-enter'); el.classList.add('modal-leave');
        var box = el.querySelector ? el.querySelector('.sheet-box') : null;
        if (box) { box.classList.remove('modal-enter'); box.classList.add('modal-leave'); }
        setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 160);
      } else if (el.parentNode) el.parentNode.removeChild(el);
    }
  };
})();
