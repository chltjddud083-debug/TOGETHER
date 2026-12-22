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
  B.state = { open: false, ymd: '', idx: 0, parsed: null, fontSize: 0 };
  B.fontSize = function () {
    if (!B.state.fontSize) {
      var v = Number(C.lsGet('tg_bible_font', 16));
      if (!v || v < 13 || v > 24) v = 16;
      B.state.fontSize = v;
    }
    return B.state.fontSize;
  };
  B.isOpen = function () { return !!B.state.open; };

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
    B.state.ymd = ymd;
    B.state.idx = idx;
    B.state.parsed = parsed;
    var root = C.$('sheetRoot');
    if (!root) { root = document.createElement('div'); root.id = 'sheetRoot'; (document.body || document.documentElement).appendChild(root); }
    var fs = B.fontSize();
    var html = '<div class="sheet-bg bible-bg modal-enter" id="bibleViewer" onclick="if(event.target===this)TG.bible.close()">' +
      '<div class="sheet-box bible-box modal-enter" role="dialog" aria-modal="true" aria-label="개역한글 성경 본문">' +
        '<div class="sheet-head bible-head">' +
          '<div class="sheet-title" id="bibleTitle">' + C.esc(parsed.title) + '<span class="sheet-sub">개역한글 · ' + C.esc(C.fmtDay(ymd)) + '</span></div>' +
          '<div class="bible-tools">' +
            '<button type="button" class="bible-font-btn" id="bibleFontDown" onclick="TG.bible.font(-1)" aria-label="글자 작게">A-</button>' +
            '<button type="button" class="bible-font-btn" id="bibleFontUp" onclick="TG.bible.font(1)" aria-label="글자 크게">A+</button>' +
            '<button type="button" class="icon-btn sheet-close" id="bibleCloseBtn" aria-label="닫기" onclick="TG.bible.close()">✕</button>' +
          '</div>' +
        '</div>' +
        '<div class="sheet-body bible-body" id="bibleBody" style="font-size:' + fs + 'px"><div class="bible-loading" id="bibleLoading">개역한글 본문을 불러오는 중…</div></div>' +
        '<div class="bible-foot"><button type="button" class="btn primary block bible-check-btn" id="bibleCheckBtn" onclick="TG.bible.toggleRead()">✓ 이 구절 읽음 체크</button></div>' +
      '</div>' +
    '</div>';
    root.insertAdjacentHTML('beforeend', html);
    B.updateCheckBtn();
    C.pushLayer({
      id: 'bible',
      close: function () { B.close(true); }
    });
    B.loadAndRender();
  };

  B.loadAndRender = function () {
    var p = B.state.parsed;
    if (!p) return;
    var token = ++B._req || (B._req = 1);
    B.loadBook(p.bookIndex).then(function (book) {
      if (!B.state.open || B._req !== token) return;
      var body = C.$('bibleBody');
      if (!body) return;
      body.innerHTML = B.versesHtml(p, book);
    }, function (e) {
      if (!B.state.open || B._req !== token) return;
      var body = C.$('bibleBody');
      if (body) {
        body.innerHTML = '<div class="empty bible-error" id="bibleError">' + C.esc(e && e.message ? e.message : '본문을 불러오지 못했습니다.') +
          '<br><button type="button" class="btn ghost small" id="bibleRetryBtn" onclick="TG.bible.loadAndRender()">다시 시도</button></div>';
      }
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
        rows.push('<div class="bible-v" data-ch="' + ch + '" data-v="' + v + '" role="button" tabindex="0" onclick="TG.bible.onVerseTap(this)" onkeydown="if(event.key===\'Enter\'||event.key===\' \'){event.preventDefault();TG.bible.onVerseTap(this);}"><span class="bible-vnum">' + v + '</span><span class="bible-vtext">' + C.esc(verses[v - 1]) + '</span></div>');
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
    if (body) body.style.fontSize = next + 'px';
    C.haptic('tap');
    return next;
  };

  B.updateCheckBtn = function () {
    if (!B.state.open) return;
    var btn = C.$('bibleCheckBtn');
    if (!btn) return;
    var me = C.auth.me();
    var done = false;
    if (me && C.missions && C.missions.mcheyneState) done = !!C.missions.mcheyneState(me.key, B.state.ymd)[B.state.idx];
    btn.textContent = done ? '읽음 완료 ✓' : '✓ 이 구절 읽음 체크';
    btn.classList.toggle('done', done);
    try { btn.setAttribute('aria-pressed', done ? 'true' : 'false'); } catch (e) {}
  };

  /* ---------------- 구절 탭 → 복사 (개역한글 문구 없이 "책 장:절 본문") ---------------- */
  B.verseRefLabel = function (ch, v) {
    var p = B.state.parsed;
    var book = p ? p.book : '';
    return book ? (book + ' ' + ch + ':' + v) : (ch + ':' + v);
  };
  B.verseCopyText = function (ch, v, text) {
    return B.verseRefLabel(ch, v) + ' ' + String(text == null ? '' : text).trim();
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
  B.onVerseTap = function (el) {
    if (!el || !B.state.open) return Promise.resolve(false);
    var ch = Number(el.getAttribute('data-ch')), v = Number(el.getAttribute('data-v'));
    if (!ch || !v) return Promise.resolve(false);
    var vt = el.querySelector ? el.querySelector('.bible-vtext') : null;
    var text = vt ? String(vt.textContent || '') : '';
    var line = B.verseCopyText(ch, v, text);
    var label = B.verseRefLabel(ch, v);
    return B.copyText(line).then(function (ok) {
      if (ok) {
        el.classList.remove('selected');
        el.classList.add('copied');
        setTimeout(function () { try { el.classList.remove('copied'); } catch (e) {} }, 1200);
        C.haptic('check');
        C.toast('복사했어요: ' + label, 'success');
      } else {
        C.haptic('tap');
        C.toast('복사가 안 됐어요. 길게 눌러 직접 복사해 주세요.', 'info');
      }
      return true;
    });
  };

  B.toggleRead = function () {
    if (!B.state.open) return Promise.resolve(false);
    var me = C.auth.me(); if (!me) return Promise.resolve(false);
    var M = C.missions;
    var ymd = B.state.ymd, idx = B.state.idx;
    if (!M || !M.refsOf || !M.refsOf(ymd)) { C.toast('이 날짜는 맥체인 읽기표에 없습니다.', 'info'); return Promise.resolve(false); }
    var was = !!M.mcheyneState(me.key, ymd)[idx];
    var p;
    try { p = M.toggleMcheyne(ymd, idx); } // 낙관적 로컬 반영은 이 호출 안에서 동기(0ms)로 끝난다
    catch (e) { C.toast(e.message || '오류', 'error'); return Promise.resolve(false); }
    C.haptic('check');
    if (!was) {
      /* 읽음 완료로 전환 → 즉시 체크 반영 & 본문 팝업을 닫고 맥체인 팝업으로 복귀 */
      B.close();
      if (M.refreshViews) { try { M.refreshViews(); } catch (e) {} }
    } else {
      B.updateCheckBtn();
      if (M.refreshViews) { try { M.refreshViews(); } catch (e) {} }
    }
    return Promise.resolve(p).then(function () {
      if (!was && M.isLateFor('mcheyne', ymd)) {
        C.toast('읽음 기록 완료 (자정 이후 지각 체크 · 벌금은 부과됩니다)', 'info');
      }
      if (M.refreshViews) { try { M.refreshViews(); } catch (e) {} }
      C._renderedVersion = C.dataVersion;
      return true;
    }, function (e) {
      if (!e.code) C.toast(e.message || '오류', 'error');
      if (B.state.open) B.updateCheckBtn();
      return false;
    });
  };

  B.close = function (immediate) {
    if (!B.state.open) return;
    var layer = C.dropLayer ? C.dropLayer('bible') : null;
    if (layer && C._releaseHistory) C._releaseHistory(layer);
    B.state.open = false;
    B.state.parsed = null;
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
