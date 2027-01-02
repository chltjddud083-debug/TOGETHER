/* 동행부 앱 — core: Firebase REST 래퍼, 로컬 캐시, 날짜/유틸, 토스트, 모달, 해시 */
window.TG = window.TG || {};
(function () {
  'use strict';
  var C = TG;
  C.APP_NAME = '동행부';
  C.VERSION = '1225-108';
  C.FB = window.TOGETHER_FB_URL || 'https://churchschool-7aad6-default-rtdb.firebaseio.com';
  C.PATHS = [
    'together_users', 'together_members', 'together_fellowship', 'together_events', 'together_mission_config',
    'together_mission_piece', 'together_mission_mcheyne', 'together_mission_thanks',
    'together_mission_prayer', 'together_attendance', 'together_accounting', 'together_meta'
  ];
  C.data = {};
  C.ui = { tab: 'home', fellowshipType: 'events', mView: 'mine', aView: 'check', accView: 'ledger' };
  C.dataLoaded = false;
  C._pendingWrites = 0; /* 1225-95: 서버 쓰기 요청 진행 중 카운트 — 재동기화(GET)가 낙관적 쓰기를 덮지 않게 */
  C._localSeq = 0;
  C._topLocalSeq = {};

  /* ---------------- 기본 유틸 ---------------- */
  C.esc = function (s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };
  C.$ = function (id) { return document.getElementById(id); };
  C.val = function (id) { var e = document.getElementById(id); return e ? String(e.value || '').trim() : ''; };
  C.checked = function (id) { var e = document.getElementById(id); return !!(e && e.checked); };
  C.clone = function (o) { return o == null ? o : JSON.parse(JSON.stringify(o)); };
  C.lsGet = function (k, d) { try { var v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } };
  C.lsSet = function (k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };
  C.lsDel = function (k) { try { localStorage.removeItem(k); } catch (e) {} };
  /* 1223-22: 같은 탭(새로고침) 한정 상태 — sessionStorage 안전 JSON */
  C.ssGet = function (k, d) { try { var v = sessionStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } };
  C.ssSet = function (k, v) { try { sessionStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };
  C.ssDel = function (k) { try { sessionStorage.removeItem(k); } catch (e) {} };

  /* ---------------- 1225-92: 교제록 본문 리치 텍스트(삼성 노트 스타일) ----------------
     · 저장은 기존 body / content 문자열 필드 그대로 — 서식이 없으면 평문 그대로 저장해 100% 호환,
       서식이 있으면 화이트리스트 HTML(<b><i><u><span style><div><br><ul><ol><li><hr> 등)만 저장한다.
     · sanitize: 허용 태그·허용 style 속성만 남기고 script·on* 속성·iframe·img 등 위험 요소는 제거.
     · toText: 저장된 HTML → 카톡 공유·일정 교제내용·월간교제록용 깔끔한 평문(☐/☑, • , 1. , ────────). */
  C.rich = (function () {
    var R = {};
    var COLORS = [
      ['#1e293b', '검정'], ['#dc2626', '빨강'], ['#2563eb', '파랑'],
      ['#16a34a', '초록'], ['#7c3aed', '보라'], ['#ea580c', '주황']
    ];
    var HILITES = [
      ['#fef08a', '노랑'], ['#bbf7d0', '연두'], ['#bae6fd', '하늘'], ['#fbcfe8', '분홍'], ['#fed7aa', '주황']
    ];
    var SIZES = [['small', '작게'], ['normal', '보통'], ['large', '크게']];
    var EMOJIS = ['🙏', '📖', '❤️', '😊', '👏', '✨', '📌', '📅', '🔥', '🎵', '🎉', '☕', '🌿', '⛪', '👍'];
    R.COLORS = COLORS; R.HILITES = HILITES; R.SIZES = SIZES; R.EMOJIS = EMOJIS;
    R.CHECK_OFF = '☐'; R.CHECK_ON = '☑'; R.HR_TEXT = '────────';

    var ALLOW_TAG = { b: 1, i: 1, u: 1, s: 1, mark: 1, span: 1, div: 1, p: 1, br: 1, ul: 1, ol: 1, li: 1, hr: 1, sub: 1, sup: 1, blockquote: 1 };
    var RENAME = { strong: 'b', em: 'i', strike: 's', del: 's' };
    var DROP_TAG = { script: 1, style: 1, iframe: 1, frame: 1, frameset: 1, object: 1, embed: 1, applet: 1, noscript: 1, template: 1, svg: 1, math: 1, link: 1, meta: 1, base: 1, title: 1, head: 1, audio: 1, video: 1, canvas: 1, form: 1, input: 1, button: 1, select: 1, option: 1, textarea: 1, img: 1, picture: 1, source: 1, track: 1 };
    var FONT_SIZE = { '1': '10px', '2': '13px', '3': '16px', '4': '18px', '5': '24px', '6': '32px', '7': '48px' };
    var COLOR_RE = /^#[0-9a-f]{3}$|^#[0-9a-f]{6}$|^rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}(\s*,\s*(?:0|1|0?\.\d+))?\s*\)$|^(?:black|white|red|green|blue|yellow|orange|purple|pink|brown|gray|grey|navy|teal|maroon|indigo|violet|darkred|darkblue|darkgreen|darkorange)$/;
    function isColor(v) { return COLOR_RE.test(String(v == null ? '' : v).trim().toLowerCase()); }
    function okFontSize(v) {
      var m = /^(\d{1,2}(?:\.\d+)?)(px|em|rem)$/.exec(v);
      if (m) { var n = parseFloat(m[1]); return m[2] === 'px' ? (n >= 8 && n <= 48) : (n >= 0.5 && n <= 3); }
      return /^(?:xx-small|x-small|small|medium|large|x-large|xx-large|smaller|larger)$/.test(v);
    }
    function cleanStyle(css) {
      var out = [];
      String(css == null ? '' : css).split(';').forEach(function (part) {
        var i = part.indexOf(':'); if (i < 0) return;
        var k = part.slice(0, i).trim().toLowerCase(), v = part.slice(i + 1).trim().replace(/\s+/g, ' ');
        var lv = v.toLowerCase(), ok = false;
        if (k === 'color' || k === 'background-color') ok = isColor(lv);
        else if (k === 'font-size') ok = okFontSize(lv);
        else if (k === 'font-weight') ok = /^(?:normal|bold|[1-9]00)$/.test(lv);
        else if (k === 'font-style') ok = /^(?:normal|italic)$/.test(lv);
        else if (k === 'text-decoration' || k === 'text-decoration-line') { k = 'text-decoration'; ok = /^(?:none|underline|line-through)$/.test(lv); }
        if (ok) out.push(k + ': ' + lv);
      });
      return out.join('; ');
    }
    function inertDoc() {
      try { if (document.implementation && document.implementation.createHTMLDocument) return document.implementation.createHTMLDocument('rt'); } catch (e) {}
      return document;
    }
    function parseHtml(html) {
      var d = inertDoc(); var box = d.createElement('div');
      box.innerHTML = String(html == null ? '' : html);
      return box;
    }
    function wrapEl(doc, out, tag, style, frag) {
      if (!style) { out.appendChild(frag); return; }
      var e = doc.createElement(tag);
      e.setAttribute('style', style);
      e.appendChild(frag);
      out.appendChild(e);
    }
    function build(src, out, doc) {
      for (var i = 0; i < src.childNodes.length; i++) {
        var ch = src.childNodes[i];
        if (ch.nodeType === 3) { out.appendChild(doc.createTextNode(ch.nodeValue)); continue; }
        if (ch.nodeType !== 1) continue;
        var tag = String(ch.nodeName || '').toLowerCase();
        if (DROP_TAG[tag]) continue;
        var frag = doc.createDocumentFragment();
        build(ch, frag, doc);
        if (tag === 'font') {
          var st = [];
          var col = String(ch.getAttribute('color') || '').trim();
          if (col && isColor(col)) st.push('color: ' + col.toLowerCase());
          var sz = String(ch.getAttribute('size') || '').trim();
          if (FONT_SIZE[sz]) st.push('font-size: ' + FONT_SIZE[sz]);
          var fs = cleanStyle(ch.getAttribute('style') || '');
          if (fs) st.push(fs);
          wrapEl(doc, out, 'span', st.join('; '), frag);
          continue;
        }
        var nt = RENAME[tag] || tag;
        if (ALLOW_TAG[nt]) {
          if (nt === 'span') wrapEl(doc, out, 'span', cleanStyle(ch.getAttribute('style') || ''), frag);
          else { var e = doc.createElement(nt); e.appendChild(frag); out.appendChild(e); }
          continue;
        }
        out.appendChild(frag); /* 허용하지 않은 태그는 안쪽 글자만 남긴다(a·img 등) */
      }
    }
    R.sanitize = function (html) {
      var s = String(html == null ? '' : html);
      if (!s) return '';
      if (s.indexOf('<') < 0) return C.esc(s);
      var src = parseHtml(s);
      var doc = src.ownerDocument || document;
      var out = doc.createElement('div');
      build(src, out, doc);
      return out.innerHTML;
    };
    var RICH_RE = /<\s*\/?\s*(?:b|strong|i|em|u|s|strike|del|mark|span|font|ul|ol|li|hr|div|p|br|blockquote|sub|sup)\b[^>]*>/i;
    R.isRich = function (s) { var str = String(s == null ? '' : s); return str.indexOf('<') >= 0 && RICH_RE.test(str); };
    function hasFormat(clean) { return /<\s*(?:b|i|u|s|mark|span|ul|ol|li|hr|blockquote|sub|sup)\b/i.test(clean); }
    function textOf(node) {
      var s = '', ch = node.childNodes;
      for (var i = 0; i < ch.length; i++) {
        var c = ch[i];
        if (c.nodeType === 3) { s += c.nodeValue; continue; }
        if (c.nodeType !== 1) continue;
        var tg = c.nodeName.toLowerCase();
        if (tg === 'br') { s += '\n'; continue; }
        if (tg === 'hr') { if (s && s.charAt(s.length - 1) !== '\n') s += '\n'; s += R.HR_TEXT + '\n'; continue; }
        if (tg === 'div' || tg === 'p' || tg === 'blockquote') {
          var onlyBr = c.childNodes.length === 1 && c.childNodes[0].nodeType === 1 && c.childNodes[0].nodeName.toLowerCase() === 'br';
          var inner = onlyBr ? '' : textOf(c).replace(/\n$/, '');
          if (s && s.charAt(s.length - 1) !== '\n') s += '\n';
          s += inner + '\n';
          continue;
        }
        if (tg === 'ul' || tg === 'ol') {
          if (s && s.charAt(s.length - 1) !== '\n') s += '\n';
          var k = 0;
          for (var j = 0; j < c.childNodes.length; j++) {
            var li = c.childNodes[j];
            if (li.nodeType !== 1 || li.nodeName.toLowerCase() !== 'li') continue;
            k++;
            var lt = textOf(li).replace(/\n$/, '');
            s += (tg === 'ol' ? (k + '. ') : '• ') + lt + '\n';
          }
          continue;
        }
        s += textOf(c);
      }
      return s;
    }
    /* HTML(또는 평문) → 깔끔한 평문: 체크박스 ☐/☑ 유지 · 글머리 '• ' · 번호 '1. ' · 구분선 ──────── */
    R.toText = function (v) {
      var s = String(v == null ? '' : v);
      if (!R.isRich(s)) return s.replace(/\r\n?/g, '\n');
      return textOf(parseHtml(R.sanitize(s))).replace(/\n+$/, '');
    };
    /* 화면 표시용 안전 HTML: 평문은 이스케이프해 그대로(줄바꿈은 CSS pre-wrap), 리치 HTML 은 sanitize */
    R.html = function (v) {
      var s = String(v == null ? '' : v);
      if (!R.isRich(s)) return C.esc(s.replace(/\r\n?/g, '\n'));
      return R.sanitize(s);
    };
    /* 편집기(contenteditable) 초기 HTML — 평문은 이스케이프 후 줄바꿈을 <br> 로 */
    R.editorHtml = function (v) {
      var s = String(v == null ? '' : v);
      if (R.isRich(s)) return R.sanitize(s);
      return C.esc(s.replace(/\r\n?/g, '\n')).replace(/\n/g, '<br>');
    };
    /* 편집기 → 저장 문자열: 서식이 하나도 없으면 평문(기존과 100% 같은 형식), 있으면 sanitize 된 HTML */
    R.fromEditor = function (el) {
      if (!el) return '';
      var clean = R.sanitize(String(el.innerHTML == null ? '' : el.innerHTML));
      if (!clean) return '';
      var plain = textOf(parseHtml(clean)).replace(/\n+$/, '');
      if (plain.trim() === '') return '';
      if (!hasFormat(clean)) return plain.replace(/^\s+|\s+$/g, '');
      return clean.replace(/^\s+|\s+$/g, '');
    };
    R.setValue = function (el, v) { if (el) el.innerHTML = R.editorHtml(v); return el; };

    /* ---------- 툴바(삼성 노트 스타일): 글자 꾸미기 · 목록/체크 · 구분선 · 실행 취소/다시 실행 · 이모티콘 ---------- */
    R.toolbarHtml = function (id) {
      var h = '<div class="rt-toolbar"' + (id ? ' id="' + C.esc(id) + '"' : '') + ' role="toolbar" aria-label="본문 꾸미기">';
      h += '<div class="rt-row">';
      h += '<button type="button" class="rt-btn" data-rt="bold" title="굵게 (B)" aria-label="굵게"><b>B</b></button>';
      h += '<button type="button" class="rt-btn" data-rt="italic" title="기울임 (I)" aria-label="기울임"><i>I</i></button>';
      h += '<button type="button" class="rt-btn" data-rt="underline" title="밑줄 (U)" aria-label="밑줄"><u>U</u></button>';
      h += '<span class="rt-sep" aria-hidden="true"></span><span class="rt-lab">글자</span>';
      COLORS.forEach(function (c) {
        h += '<button type="button" class="rt-swatch" data-rt="color" data-val="' + c[0] + '" style="--sw:' + c[0] + '" title="글자색 ' + c[1] + '" aria-label="글자색 ' + c[1] + '"></button>';
      });
      h += '<span class="rt-sep" aria-hidden="true"></span><span class="rt-lab">형광</span>';
      HILITES.forEach(function (c) {
        h += '<button type="button" class="rt-swatch rt-hl" data-rt="hilite" data-val="' + c[0] + '" style="--sw:' + c[0] + '" title="형광펜 ' + c[1] + '" aria-label="형광펜 ' + c[1] + '"></button>';
      });
      h += '<span class="rt-sep" aria-hidden="true"></span>';
      SIZES.forEach(function (s) {
        h += '<button type="button" class="rt-btn rt-txt" data-rt="size" data-val="' + s[0] + '" title="글자 크기 ' + s[1] + '" aria-label="글자 크기 ' + s[1] + '">' + s[1] + '</button>';
      });
      h += '<span class="rt-sep" aria-hidden="true"></span>';
      h += '<button type="button" class="rt-btn" data-rt="undo" title="실행 취소" aria-label="실행 취소">↩</button>';
      h += '<button type="button" class="rt-btn" data-rt="redo" title="다시 실행" aria-label="다시 실행">↪</button>';
      h += '</div><div class="rt-row">';
      h += '<button type="button" class="rt-btn rt-txt" data-rt="ul" title="글머리 기호" aria-label="글머리 기호">• 목록</button>';
      h += '<button type="button" class="rt-btn rt-txt" data-rt="ol" title="번호 목록" aria-label="번호 목록">1. 목록</button>';
      h += '<button type="button" class="rt-btn rt-txt" data-rt="check" title="체크박스" aria-label="체크박스">☐ 체크</button>';
      h += '<button type="button" class="rt-btn rt-txt" data-rt="hr" title="구분선" aria-label="구분선">— 구분선</button>';
      h += '<span class="rt-sep" aria-hidden="true"></span>';
      EMOJIS.forEach(function (em) {
        h += '<button type="button" class="rt-btn rt-emoji" data-rt="emoji" data-val="' + em + '" title="' + em + ' 넣기" aria-label="' + em + ' 넣기">' + em + '</button>';
      });
      h += '</div></div>';
      return h;
    };

    /* ---------- 선택 영역·실행 ---------- */
    function notify(editor) { try { editor.dispatchEvent(new Event('input', { bubbles: true })); } catch (e) {} }
    function saveSel(editor) {
      try {
        var sel = window.getSelection && window.getSelection();
        if (!sel || !sel.rangeCount) return;
        var r = sel.getRangeAt(0);
        if (editor.contains(r.commonAncestorContainer)) editor._rtRange = r.cloneRange();
      } catch (e) {}
    }
    function restoreSel(editor) {
      try {
        var sel = window.getSelection && window.getSelection();
        var inEditor = false;
        if (sel && sel.rangeCount) { try { inEditor = editor.contains(sel.getRangeAt(0).commonAncestorContainer); } catch (e1) {} }
        if (inEditor) return; /* 이미 편집기 안에 선택·캐럿이 있으면 그대로 쓴다 */
        editor.focus();
        sel = window.getSelection && window.getSelection();
        if (!sel) return;
        if (editor._rtRange && editor.contains(editor._rtRange.commonAncestorContainer)) {
          sel.removeAllRanges(); sel.addRange(editor._rtRange);
        }
      } catch (e) {}
    }
    function selRange(editor) {
      try {
        var sel = window.getSelection && window.getSelection();
        if (sel && sel.rangeCount) {
          var r = sel.getRangeAt(0);
          if (editor.contains(r.commonAncestorContainer)) return r;
        }
        if (editor._rtRange && editor.contains(editor._rtRange.commonAncestorContainer)) return editor._rtRange;
      } catch (e) {}
      return null;
    }
    function exec(editor, cmd, val) {
      if (typeof document.execCommand !== 'function') return false;
      try {
        var r = document.execCommand(cmd, false, val == null ? null : val);
        if (r) notify(editor);
        return !!r;
      } catch (e) { return false; }
    }
    function wrapSel(editor, tag, style) {
      var r = selRange(editor);
      if (!r || r.collapsed) return false;
      var el = document.createElement(tag);
      var st = cleanStyle(style || '');
      if (tag === 'span' && st) el.setAttribute('style', st);
      try { el.appendChild(r.extractContents()); r.insertNode(el); } catch (e) { return false; }
      try {
        var nr = document.createRange(); nr.selectNodeContents(el);
        var sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(nr);
        saveSel(editor);
      } catch (e2) {}
      notify(editor);
      return true;
    }
    function insertText(editor, text) {
      if (exec(editor, 'insertText', text)) return true;
      var r = selRange(editor);
      if (!r) { editor.appendChild(document.createTextNode(text)); notify(editor); return true; }
      try {
        r.deleteContents();
        var tn = document.createTextNode(text);
        r.insertNode(tn);
        var nr = document.createRange(); nr.setStartAfter(tn); nr.collapse(true);
        var sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(nr);
        saveSel(editor);
        notify(editor);
        return true;
      } catch (e) { return false; }
    }
    function insertHr(editor) {
      if (exec(editor, 'insertHorizontalRule')) return true;
      var r = selRange(editor);
      if (!r) { editor.appendChild(document.createElement('hr')); notify(editor); return true; }
      try {
        r.deleteContents();
        var hr = document.createElement('hr');
        r.insertNode(hr);
        var br = document.createElement('br');
        if (hr.parentNode) hr.parentNode.insertBefore(br, hr.nextSibling);
        var nr = document.createRange(); nr.setStartAfter(br); nr.collapse(true);
        var sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(nr);
        saveSel(editor);
        notify(editor);
        return true;
      } catch (e) { return false; }
    }
    R.exec = function (editor, cmd, val) {
      if (!editor || editor.getAttribute('contenteditable') === 'false') return false;
      restoreSel(editor);
      if (cmd === 'bold' || cmd === 'italic' || cmd === 'underline') {
        if (exec(editor, cmd)) return true;
        return wrapSel(editor, cmd === 'bold' ? 'b' : (cmd === 'italic' ? 'i' : 'u'), '');
      }
      if (cmd === 'color') {
        if (exec(editor, 'foreColor', val)) return true;
        return wrapSel(editor, 'span', 'color: ' + val);
      }
      if (cmd === 'hilite') {
        if (exec(editor, 'hiliteColor', val)) return true;
        return wrapSel(editor, 'span', 'background-color: ' + val);
      }
      if (cmd === 'size') {
        var em = val === 'small' ? '0.85em' : (val === 'large' ? '1.25em' : '1em');
        return wrapSel(editor, 'span', 'font-size: ' + em);
      }
      if (cmd === 'ul') return exec(editor, 'insertUnorderedList');
      if (cmd === 'ol') return exec(editor, 'insertOrderedList');
      if (cmd === 'undo') return exec(editor, 'undo');
      if (cmd === 'redo') return exec(editor, 'redo');
      if (cmd === 'hr') return insertHr(editor);
      if (cmd === 'check') return insertText(editor, R.CHECK_OFF + ' ');
      if (cmd === 'emoji') return insertText(editor, val || '');
      return false;
    };

    /* 체크박스 클릭 토글: ☐ ↔ ☑ (편집기에서 글자를 클릭하면 바로 바뀐다) */
    function toggleCheckNode(editor, node, off) {
      if (!node || node.nodeType !== 3) return false;
      var s = String(node.nodeValue || ''), i = -1;
      if (s.charAt(off) === R.CHECK_OFF || s.charAt(off) === R.CHECK_ON) i = off;
      else if (off > 0 && (s.charAt(off - 1) === R.CHECK_OFF || s.charAt(off - 1) === R.CHECK_ON)) i = off - 1;
      if (i < 0) return false;
      var ch = s.charAt(i) === R.CHECK_OFF ? R.CHECK_ON : R.CHECK_OFF;
      node.nodeValue = s.slice(0, i) + ch + s.slice(i + 1);
      try {
        var r = document.createRange(); r.setStart(node, i + 1); r.collapse(true);
        var sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(r);
        saveSel(editor);
      } catch (e) {}
      notify(editor);
      return true;
    }
    R._toggleCheckNode = toggleCheckNode;
    R.toggleCheckAt = function (editor, x, y) {
      var p = null;
      try {
        if (document.caretRangeFromPoint) { var cr = document.caretRangeFromPoint(x, y); if (cr) p = { node: cr.startContainer, off: cr.startOffset }; }
        else if (document.caretPositionFromPoint) { var cp = document.caretPositionFromPoint(x, y); if (cp) p = { node: cp.offsetNode, off: cp.offset }; }
      } catch (e) {}
      if (!p || !editor.contains(p.node)) return false;
      return toggleCheckNode(editor, p.node, p.off);
    };

    /* 편집기 + 툴바 연결 — 툴바 mousedown preventDefault 로 편집기 선택/캐럿 유지 */
    R.attach = function (editor, toolbar) {
      if (!editor) return;
      /* .value 편의 접근 — 평문이면 평문, 서식이 있으면 HTML (기존 textarea 코드·테스트와 호환) */
      try {
        if (editor.tagName !== 'TEXTAREA' && !('value' in editor)) {
          Object.defineProperty(editor, 'value', {
            configurable: true,
            get: function () { return R.fromEditor(editor); },
            set: function (v) { R.setValue(editor, v); notify(editor); }
          });
        }
      } catch (e) {}
      if (!editor._rtBound) {
        editor._rtBound = true;
        editor.addEventListener('keyup', function () { saveSel(editor); });
        editor.addEventListener('mouseup', function () { saveSel(editor); });
        editor.addEventListener('touchend', function () { saveSel(editor); });
        editor.addEventListener('input', function () {
          saveSel(editor);
          if (C.fellowship && C.fellowship.autoGrow) { try { C.fellowship.autoGrow(editor); } catch (e) {} }
        });
        editor.addEventListener('click', function (ev) {
          if (!ev || typeof ev.clientX !== 'number') return;
          if (editor.getAttribute('contenteditable') === 'false') return;
          var x = ev.clientX, y = ev.clientY;
          setTimeout(function () { R.toggleCheckAt(editor, x, y); }, 0);
        });
      }
      if (toolbar && !toolbar._rtBound) {
        toolbar._rtBound = true;
        toolbar.addEventListener('mousedown', function (ev) {
          var b = ev.target && ev.target.closest ? ev.target.closest('button') : null;
          if (b) ev.preventDefault();
        });
        toolbar.addEventListener('click', function (ev) {
          var b = ev.target && ev.target.closest ? ev.target.closest('button[data-rt]') : null;
          if (!b || b.disabled) return;
          if (editor.isConnected === false) return;
          ev.preventDefault();
          R.exec(editor, b.getAttribute('data-rt'), b.getAttribute('data-val'));
        });
      }
    };
    return R;
  })();

  /* ---------------- 1225-81: 공유 링크·딥링크 공통 규칙 (모든 공유 링크의 원천) ----------------
     - 공유 URL은 항상 C.link.build(...) 로 만든다: https://<host>/TOGETHER/?<params>
       (파라미터 순서 tab → subtab → open → date → session → event 고정)
     - 인앱 브라우저(카톡·라인·네이버·인스타·페북·밴드·다음·일반 웹뷰)는 Android에서
       intent:// 로 Chrome/설치된 웹앱을 바로 열기 시도한다 — 현재 쿼리(search)와 해시(hash)를 그대로 보존.
     - ?nointent=1 · ?inapp=off 로 끌 수 있고, 설치된 앱(standalone)이나 일반 브라우저에서는 쓰지 않는다. */
  C.LINK_BASE = 'https://chltjddud083-debug.github.io/TOGETHER/';
  C.link = (function () {
    var L = {};
    L.BASE = C.LINK_BASE;
    L.PARAM_ORDER = ['tab', 'subtab', 'open', 'date', 'session', 'event', 'fellow'];
    /* 공유/딥링크 URL 하나로 만들기 — 빈 값은 빼고, 알려진 키를 먼저 고정 순서로 붙인다 */
    L.build = function (params, base) {
      var b = base || L.BASE, p = params || {}, keys = [], k, i;
      for (i = 0; i < L.PARAM_ORDER.length; i++) {
        k = L.PARAM_ORDER[i];
        if (p[k] !== undefined && p[k] !== null && p[k] !== '') keys.push(k);
      }
      for (k in p) {
        if (!Object.prototype.hasOwnProperty.call(p, k)) continue;
        if (L.PARAM_ORDER.indexOf(k) >= 0) continue;
        if (p[k] === undefined || p[k] === null || p[k] === '') continue;
        keys.push(k);
      }
      if (!keys.length) return b;
      var qs = keys.map(function (kk) { return encodeURIComponent(kk) + '=' + encodeURIComponent(String(p[kk])); }).join('&');
      return b + '?' + qs;
    };
    /* 일정카드 공유 링크: https://…/TOGETHER/?event=<id> */
    L.event = function (id) { return L.build({ event: String(id == null ? '' : id) }); };
    /* 1225-91: 교제록 카드 공유 링크: https://…/TOGETHER/?tab=fellowship&subtab=<dept|officer|visit>&fellow=<id>
       열면 교제록 해당 서브탭으로 이동해 그 카드를 자동 펼침·스크롤한다. */
    L.fellowship = function (id, type) {
      var t = ['dept', 'officer', 'visit'].indexOf(type) >= 0 ? type : '';
      return L.build({ tab: 'fellowship', subtab: t, fellow: String(id == null ? '' : id) });
    };
    /* 인앱 브라우저 판별 — ''이면 일반 브라우저(Chrome·Safari 등)
       카톡·카카오스토리·네이버·다음·인스타·페북(메신저)·밴드·라인·텔레그램·틱톡·스냅챗·왓츠앱·X·링크드인·핀터레스트·안드로이드 웹뷰('; wv') */
    L.detectInapp = function (ua) {
      ua = String(ua == null ? ((typeof navigator !== 'undefined' && navigator.userAgent) || '') : ua);
      if (/KAKAOTALK/i.test(ua)) return 'kakao';
      if (/KAKAOSTORY/i.test(ua)) return 'kakaostory';
      if (/NAVER\s*\(inapp/i.test(ua) || /\bNAVER\b/i.test(ua)) return 'naver';
      if (/DaumApps|\bDaum\b/i.test(ua)) return 'daum';
      if (/Instagram/i.test(ua)) return 'instagram';
      if (/FBAN|FBAV|FB_IAB|FBIOS|Messenger/i.test(ua)) return 'facebook';
      if (/\bBAND\//i.test(ua)) return 'band';
      if (/\bLine\//i.test(ua)) return 'line';
      if (/Telegram/i.test(ua)) return 'telegram';
      if (/TikTok|musical_ly|BytedanceWebview|trill_/i.test(ua)) return 'tiktok';
      if (/Snapchat/i.test(ua)) return 'snapchat';
      if (/WhatsApp/i.test(ua)) return 'whatsapp';
      if (/\bTwitter\b|TwitterAndroid/i.test(ua)) return 'twitter';
      if (/LinkedInApp/i.test(ua)) return 'linkedin';
      if (/Pinterest/i.test(ua)) return 'pinterest';
      if (/;\s*wv\)/i.test(ua)) return 'webview';
      return '';
    };
    L.isAndroid = function (ua) {
      ua = String(ua == null ? ((typeof navigator !== 'undefined' && navigator.userAgent) || '') : ua);
      return /Android/i.test(ua);
    };
    /* 설치된 웹앱(PWA/WebAPK standalone)으로 지금 열려 있는지 */
    L.isStandalone = function () {
      try {
        if (window.matchMedia && (window.matchMedia('(display-mode: standalone)').matches || window.matchMedia('(display-mode: minimal-ui)').matches || window.matchMedia('(display-mode: window-controls-overlay)').matches)) return true;
      } catch (e) {}
      try { if (typeof navigator !== 'undefined' && navigator.standalone === true) return true; } catch (e2) {}
      return false;
    };
    /* ?nointent=1 또는 ?inapp=off 이면 인앱 안내·이동을 끈다 */
    L.isDisabled = function (search) {
      var s = String(search == null ? ((typeof location !== 'undefined' && location.search) || '') : search);
      return /(^|[?&])(?:nointent=1|inapp=off)(&|$)/.test(s);
    };
    /* 해시(#sec81 또는 #student?div=elem 같은 형태)를 쿼리 파라미터로 옮긴다.
       intent:// 규격에서 # 뒤는 #Intent; 자리라 해시를 그대로 실을 수 없다.
       원래 해시까지 포함한 주소 전체는 S.browser_fallback_url 에 그대로 보존한다. */
    L.hashToQuery = function (u) {
      var h = String((u && u.hash) || '').replace(/^#/, '');
      if (!h) return '';
      var qi = h.indexOf('?');
      var name = qi >= 0 ? h.slice(0, qi) : h;
      var search = String((u && u.search) || '');
      var out = [];
      function hasKey(k) {
        try { return new RegExp('[?&]' + String(k).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '=').test(search); } catch (e) { return false; }
      }
      if (name && !hasKey('h')) out.push('h=' + encodeURIComponent(name));
      if (qi >= 0) {
        h.slice(qi + 1).split('&').forEach(function (kv) {
          if (!kv) return;
          var eq = kv.indexOf('=');
          var rawK = eq >= 0 ? kv.slice(0, eq) : kv;
          var rawV = eq >= 0 ? kv.slice(eq + 1) : '';
          var k = '', v = '';
          try { k = decodeURIComponent(rawK); v = decodeURIComponent(rawV); } catch (e) { k = rawK; v = rawV; }
          if (!k || hasKey(k)) return;
          if (out.some(function (s) { return s.indexOf(encodeURIComponent(k) + '=') === 0; })) return;
          out.push(encodeURIComponent(k) + '=' + encodeURIComponent(v));
        });
      }
      return out.join('&');
    };
    /* https URL → Android intent://
       - host·path·query 보존, 해시(#...)는 #Intent; 와 충돌하므로 hashToQuery 로 쿼리에 옮긴다.
       - package 를 지정하지 않는다: package=com.android.chrome 을 넣으면 크롬 브라우저 탭이 열려
         홈 화면의 설치된 앱(WebAPK)이 링크를 가로채지 못한다. package 를 빼면 Android OS 가
         설치된 앱(WebAPK)을 먼저 매칭하고, 없거나 막히면 S.browser_fallback_url 로 연다. */
    L.intentUrl = function (href) {
      try {
        var u = new URL(String(href));
        if (!/^https?:$/i.test(u.protocol)) return '';
        var search = u.search || '';
        var extra = L.hashToQuery(u);
        if (extra) search += (search ? '&' : '?') + extra;
        return 'intent://' + u.host + u.pathname + search +
          '#Intent;scheme=' + u.protocol.replace(':', '') +
          ';action=android.intent.action.VIEW;category=android.intent.category.BROWSABLE;' +
          'S.browser_fallback_url=' + encodeURIComponent(u.href) + ';end';
      } catch (e) { return ''; }
    };
    /* 카카오톡 인앱 → 카톡 밖 브라우저로 열기 (Android·iOS 모두 지원) */
    L.extUrl = function (kind, href) {
      if (kind === 'kakao') return 'kakaotalk://web/openExternal?url=' + encodeURIComponent(String(href || ''));
      return '';
    };
    return L;
  })();

  /* ---------------- 햅틱(진동) 피드백 ---------------- */
  C.HAPTIC = { tap: 8, toggle: 14, check: 14, success: [18, 30, 22], warn: [30, 40, 30], error: [30, 40, 30], alarm: [600, 150, 600, 150, 800, 200, 600, 150, 800] };
  /* 한 번 누르면 딱 1번만(1223-13): 전역 pointerdown tap 진동 1틱(8ms)이 울린 뒤 700ms 안에는
     어떤 일반(동기) haptic(tap/toggle/check/success/warn)도 navigator.vibrate를 호출하지 않는다.
     일반 버튼 클릭 핸들러의 햅틱 호출은 각 모듈에서 제거했고, 이 가드는 키보드·프로그래밍 호출까지 막아 준다.
     error(오류)·alarm(기도 10분 완료 등 비동기 알림)은 터치 dedup 예외 — 항상 울림. */
  C.HAPTIC_DEDUP_MS = 700;
  C._lastTouchHapticAt = 0; /* 전역 pointerdown tap 햅틱이 울린 시각 */
  C._HAPTIC_ASYNC = { error: true, alarm: true };
  C._vibrate = function (type) {
    var p = C.HAPTIC[type]; if (p === undefined) p = C.HAPTIC.tap;
    try {
      if (window.navigator && typeof window.navigator.vibrate === 'function') { window.navigator.vibrate(p); return true; }
    } catch (e) {}
    return false;
  };
  C.haptic = function (type) {
    if (!C._HAPTIC_ASYNC[type] && C._lastTouchHapticAt && (Date.now() - C._lastTouchHapticAt) < C.HAPTIC_DEDUP_MS) return false;
    return C._vibrate(type);
  };
  /* 전역 pointerdown 전용: 새 터치 사이클의 첫 진동(항상 울림) — 이후 같은 사이클의 click 핸들러 햅틱은 C.haptic 가드가 막는다 */
  C._touchHaptic = function (type) {
    C._lastTouchHapticAt = Date.now();
    return C._vibrate(type || 'tap');
  };

  /* ---------------- 마지막 화면(탭·서브탭·세부 상태) 저장/복원 (1223-22 확장) ---------------- */
  C.ROUTE_KEY = 'tg_last_route';
  /* 1223-22: 열려 있던 안전한 조회 팝업(미션 시트·일정 날짜 팝업) — 같은 탭 새로고침 한정(sessionStorage) */
  C.SHEET_KEY = 'tg_open_sheet';
  C.SAFE_SHEETS = ['mcheyne', 'prayer', 'piece', 'thanks', 'weekly'];
  C.saveOpenSheet = function (v) { if (v && typeof v === 'object') C.ssSet(C.SHEET_KEY, v); else C.ssDel(C.SHEET_KEY); };
  C.clearOpenSheet = function () { C.ssDel(C.SHEET_KEY); };
  C.loadOpenSheet = function () { var s = C.ssGet(C.SHEET_KEY, null); return (s && typeof s === 'object') ? s : null; };

  /* 1223-22: 화면별 세부 상태 수집/복원 — 각 모듈의 viewState()/restoreViewState()가 안전 검증을 담당 */
  C.collectViewStates = function () {
    var v = {};
    try { if (C.events && C.events.viewState) v.events = C.events.viewState(); } catch (e) {}
    try { if (C.attendance && C.attendance.viewState) v.attendance = C.attendance.viewState(); } catch (e) {}
    try { if (C.accounting && C.accounting.viewState) v.accounting = C.accounting.viewState(); } catch (e) {}
    try { if (C.missions && C.missions.viewState) v.missions = C.missions.viewState(); } catch (e) {}
    try { if (C.home && C.home.viewState) v.home = C.home.viewState(); } catch (e) {}
    return v;
  };
  C.applyViewStates = function (v) {
    if (!v || typeof v !== 'object') return false;
    try { if (C.events && C.events.restoreViewState && v.events) C.events.restoreViewState(v.events); } catch (e) {}
    try { if (C.attendance && C.attendance.restoreViewState && v.attendance) C.attendance.restoreViewState(v.attendance); } catch (e) {}
    try { if (C.accounting && C.accounting.restoreViewState && v.accounting) C.accounting.restoreViewState(v.accounting); } catch (e) {}
    try { if (C.missions && C.missions.restoreViewState && v.missions) C.missions.restoreViewState(v.missions); } catch (e) {}
    try { if (C.home && C.home.restoreViewState && v.home) C.home.restoreViewState(v.home); } catch (e) {}
    return true;
  };
  C.saveRoute = function () {
    try {
      C.lsSet(C.ROUTE_KEY, {
        tab: C.ui.tab || 'home', mView: C.ui.mView || 'mine', fellowshipType: C.ui.fellowshipType || 'events',
        aView: C.ui.aView || 'check', adView: C.ui.adView || 'me', accView: C.ui.accView || 'ledger',
        view: C.collectViewStates(), savedAt: Date.now()
      });
    } catch (e) {}
  };
  C.restoreRoute = function () {
    var r = C.lsGet(C.ROUTE_KEY, null); if (!r || typeof r !== 'object') return false;
    var tabs = ['home', 'mission', 'fellowship', 'meeting', 'accounting', 'admin'];
    if (tabs.indexOf(r.tab) >= 0) C.ui.tab = r.tab;
    if (['mine', 'all', 'config'].indexOf(r.mView) >= 0) C.ui.mView = r.mView;
    if (['events', 'monthly', 'dept', 'officer', 'visit'].indexOf(r.fellowshipType) >= 0) C.ui.fellowshipType = r.fellowshipType;
    if (['check', 'stats'].indexOf(r.aView) >= 0) C.ui.aView = r.aView;
    if (['me', 'users', 'history', 'backup', 'rules'].indexOf(r.adView) >= 0) C.ui.adView = r.adView;
    if (['ledger', 'dues'].indexOf(r.accView) >= 0) C.ui.accView = r.accView;
    else if (C.ui.accView !== 'dues') C.ui.accView = 'ledger';
    var admin = !!(C.auth && C.auth.isAdmin && C.auth.isAdmin());
    if (C.ui.mView === 'config' && !admin) C.ui.mView = 'mine';
    if ((C.ui.adView === 'rules' || C.ui.adView === 'history') && !admin) C.ui.adView = 'me';
    if (r.view && typeof r.view === 'object') C.applyViewStates(r.view);
    return true;
  };
  C.clearRoute = function () {
    C.lsDel(C.ROUTE_KEY);
    C.ssDel(C.SHEET_KEY);
    C.ssDel(C.SCROLL_KEY);
    C._scrollPending = false; C._scrollTargetY = 0; C._scrollRestored = true;
  };

  /* ---------------- 1225-80: 콜드 스타트(앱을 완전히 꺼졌다 새로 켬) 판별 · 첫 서브탭 기본값 ----------------
     같은 탭 안 새로고침(서비스워커 자동 리로드 포함)은 sessionStorage 가 유지되므로 마지막 화면을 복원하고,
     새 탭·앱 재실행은 sessionStorage 가 비어 있어(콜드 스타트) 메인 탭 홈 + 모든 탭의 첫 서브탭으로 시작한다. */
  C.SESSION_KEY = 'tg_session_alive';
  C.isWarmSession = function () { return !!C.ssGet(C.SESSION_KEY, null); };
  C.markSessionAlive = function () { C.ssSet(C.SESSION_KEY, { at: Date.now() }); };
  /* 메인 탭별 첫 번째 서브탭 키 (C.SUBTAB_ORDER 각 탭의 첫 항목과 동일) */
  C.FIRST_SUBTAB = { mission: 'mine', fellowship: 'events', meeting: 'check', accounting: 'ledger', admin: 'me' };
  C.resetSubtab = function (tab) {
    var first = C.FIRST_SUBTAB[tab] || '';
    if (!C.ui) C.ui = {};
    if (tab === 'mission') C.ui.mView = first;
    else if (tab === 'fellowship') C.ui.fellowshipType = first;
    else if (tab === 'meeting') C.ui.aView = first;
    else if (tab === 'accounting') C.ui.accView = first;
    else if (tab === 'admin') C.ui.adView = first;
    return first;
  };
  /* 콜드 스타트 기본값 — 메인 탭 홈 · 모든 탭의 첫 서브탭 · 홈 화면 상태 초기화 · 일정 달력 기본 펼침(1225-86) */
  C.resetTabDefaults = function () {
    if (!C.ui) C.ui = {};
    C.ui.tab = 'home';
    ['mission', 'fellowship', 'meeting', 'accounting', 'admin'].forEach(function (t) { C.resetSubtab(t); });
    try { if (C.home) { C.home.attFilter = 'all'; C.home.upOpen = false; } } catch (e) {}
    try { if (C.events && C.events.resetViewDefaults) C.events.resetViewDefaults(); } catch (e) {}
    return C.ui;
  };

  /* ---------------- 1223-22: 스크롤 위치 저장/복원 (sessionStorage · 새로고침 한정) ---------------- */
  C.SCROLL_KEY = 'tg_scroll_pos';
  C._scrollTimer = 0;
  C._scrollMemInit = false;
  C._scrollPending = false;   /* 복원 대기: 이 동안에는 스크롤 저장을 잠시 멈춰 목표 위치를 덮어쓰지 않는다 */
  C._scrollRestored = false;  /* 한 번 복원했는지 */
  C._scrollTargetY = 0;
  C._scrollSig = function () { return (C.ui && C.ui.tab ? C.ui.tab : 'home') + '|' + (C.currentSubtab ? C.currentSubtab() : ''); };
  C.saveScrollNow = function () {
    if (C._scrollPending) return;
    try {
      var y = Math.round((window.scrollY != null ? window.scrollY : (window.pageYOffset || 0)) || 0);
      C.ssSet(C.SCROLL_KEY, { sig: C._scrollSig(), y: y });
    } catch (e) {}
  };
  C.applyScrollRestore = function () {
    if (!C._scrollPending) return false;
    var y = Math.round(Number(C._scrollTargetY) || 0);
    if (!(y > 0)) return false;
    try { window.scrollTo({ top: y, left: 0, behavior: 'instant' }); }
    catch (e) { try { window.scrollTo(0, y); } catch (e2) {} }
    return true;
  };
  C.restoreScroll = function () {
    if (C._scrollRestored) return false;
    C._scrollRestored = true;
    var s = C.ssGet(C.SCROLL_KEY, null);
    if (!s || typeof s !== 'object') return false;
    var y = Math.round(Number(s.y) || 0);
    if (!(y > 0)) return false;
    if (s.sig && s.sig !== C._scrollSig()) return false;
    C._scrollTargetY = y; C._scrollPending = true;
    return C.applyScrollRestore();
  };
  /* 첫 데이터 동기화·재렌더 뒤 한 번 더 위치 보정 후 저장 재개 (캐시가 없어 첫 렌더가 짧았던 경우 대비) */
  C.finishScrollRestore = function () {
    if (!C._scrollPending) return false;
    var ok = C.applyScrollRestore();
    C._scrollPending = false;
    return ok;
  };
  C.cancelScrollRestore = function () { C._scrollPending = false; C._scrollTargetY = 0; C._scrollRestored = true; };
  C.clearScroll = function () { C.ssDel(C.SCROLL_KEY); };
  C.initScrollMemory = function () {
    if (C._scrollMemInit) return;
    C._scrollMemInit = true;
    try {
      window.addEventListener('scroll', function () {
        if (C._scrollTimer) return;
        C._scrollTimer = setTimeout(function () { C._scrollTimer = 0; C.saveScrollNow(); }, 150);
      }, { passive: true });
      window.addEventListener('beforeunload', function () { C.saveScrollNow(); });
      window.addEventListener('pagehide', function () { C.saveScrollNow(); });
      document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'hidden') C.saveScrollNow(); });
    } catch (e) {}
  };

  /* ---------------- 개인별 출석체크 알림 설정 (together_users/<userKey>/notifPrefs) ---------------- */
  C.NOTIF_DEFAULTS = {
    enabled: true,
    wed: { on: true, time: '19:00', label: '수요말씀' },
    sat: { on: true, time: '18:30', label: '청년회교제' },
    sun: { on: true, time: '10:30', label: '주일말씀' }
  };
  C.notifPrefsDefaults = function () { return C.clone(C.NOTIF_DEFAULTS); };
  C.validHm = function (t) {
    return /^([01]\d|2[0-3]):[0-5]\d$/.test(String(t || ''));
  };
  C.normalizeNotifPrefs = function (p) {
    var d = C.NOTIF_DEFAULTS, src = (p && typeof p === 'object') ? p : {};
    var out = { enabled: src.enabled === undefined ? d.enabled : !!src.enabled };
    ['wed', 'sat', 'sun'].forEach(function (k) {
      var s = (src[k] && typeof src[k] === 'object') ? src[k] : {};
      out[k] = {
        on: s.on === undefined ? d[k].on : !!s.on,
        time: C.validHm(s.time) ? String(s.time) : d[k].time,
        label: d[k].label
      };
    });
    return out;
  };
  C.notifPrefs = function (ukey) {
    var u = (C.data.together_users || {})[ukey] || {};
    return C.normalizeNotifPrefs(u.notifPrefs);
  };

  /* ---------------- 날짜 유틸 (로컬 시간 기준 YYYY-MM-DD) ---------------- */
  function p2(n) { return (n < 10 ? '0' : '') + n; }
  C.ymd = function (d) { return d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate()); };
  C.today = function () { return C.ymd(new Date()); };
  C.parseYmd = function (s) { var a = String(s || '').split('-'); return new Date(+a[0], (+a[1] || 1) - 1, +a[2] || 1); };
  C.isYmd = function (s) { return /^\d{4}-\d{2}-\d{2}$/.test(String(s || '')); };
  C.addDays = function (s, n) { var d = C.parseYmd(s); d.setDate(d.getDate() + n); return C.ymd(d); };
  C.dow = function (s) { return C.parseYmd(s).getDay(); };
  C.DOW = ['일', '월', '화', '수', '목', '금', '토'];
  C.weekStart = function (s) { var d = C.parseYmd(s); var w = (d.getDay() + 6) % 7; d.setDate(d.getDate() - w); return C.ymd(d); };
  C.weekEnd = function (s) { return C.addDays(C.weekStart(s), 6); };
  C.monthStart = function (s) { return s.slice(0, 8) + '01'; };
  C.monthEnd = function (s) { var d = C.parseYmd(s); return C.ymd(new Date(d.getFullYear(), d.getMonth() + 1, 0)); };
  C.diffDays = function (a, b) { return Math.round((C.parseYmd(b) - C.parseYmd(a)) / 86400000); };
  C.rangeDays = function (from, to) { var out = [], s = from, guard = 0; while (s <= to && guard++ < 5000) { out.push(s); s = C.addDays(s, 1); } return out; };
  C.fmtDay = function (s, short) {
    if (!C.isYmd(s)) return String(s || '');
    var d = C.parseYmd(s);
    var w = ' (' + C.DOW[d.getDay()] + ')';
    if (short) return (d.getMonth() + 1) + '월 ' + d.getDate() + '일' + w;
    return d.getFullYear() + '년 ' + (d.getMonth() + 1) + '월 ' + d.getDate() + '일' + w;
  };
  C.fmtShort = function (s) { if (!C.isYmd(s)) return String(s || ''); var d = C.parseYmd(s); return p2(d.getMonth() + 1) + '/' + p2(d.getDate()) + ' (' + C.DOW[d.getDay()] + ')'; };
  C.won = function (n) { return (Number(n) || 0).toLocaleString('ko-KR') + '원'; };
  C.relTime = function (ts) {
    if (!ts) return '';
    var s = Math.floor((Date.now() - ts) / 1000);
    if (s < 60) return '방금 전';
    if (s < 3600) return Math.floor(s / 60) + '분 전';
    if (s < 86400) return Math.floor(s / 3600) + '시간 전';
    if (s < 86400 * 30) return Math.floor(s / 86400) + '일 전';
    var d = new Date(ts); return d.getFullYear() + '.' + p2(d.getMonth() + 1) + '.' + p2(d.getDate());
  };
  C.tsFmt = function (ts) { if (!ts) return ''; var d = new Date(ts); return d.getFullYear() + '.' + p2(d.getMonth() + 1) + '.' + p2(d.getDate()) + ' ' + p2(d.getHours()) + ':' + p2(d.getMinutes()); };
  /* 1223-12: 최근 접속일 표시 — 오늘이면 "오늘 15:30" · 같은 해 "12/20" · 다른 해 "2026.12.20" · 없으면 "접속 기록 없음" */
  C.lastSeenInfo = function (ts) {
    var t = (ts == null || ts === '') ? 0 : +ts;
    var d = t > 0 ? new Date(t) : null;
    if (!d || isNaN(d.getTime())) return { short: '접속 기록 없음', full: '최근 접속 기록이 없습니다', none: true };
    var now = new Date(), hm = p2(d.getHours()) + ':' + p2(d.getMinutes());
    var sameDay = d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
    var short = sameDay ? ('오늘 ' + hm) : (d.getFullYear() === now.getFullYear() ? ((d.getMonth() + 1) + '/' + d.getDate()) : (d.getFullYear() + '.' + (d.getMonth() + 1) + '.' + d.getDate()));
    var full = '최근 접속: ' + d.getFullYear() + '.' + (d.getMonth() + 1) + '.' + d.getDate() + ' ' + hm;
    return { short: short, full: full, none: false };
  };
  /* mcheyne-data.js의 풀네임을 약어로: "창세기 1" -> "창 1" */
  C.abbrRef = function (full) {
    var s = String(full || ''), ab = (window.MCHEYNE && window.MCHEYNE.abbr) || {};
    var best = null;
    for (var k in ab) { if (s.indexOf(k + ' ') === 0 && (!best || k.length > best.length)) best = k; }
    return best ? ab[best] + s.slice(best.length) : s;
  };

  /* ---------------- SHA-256 (crypto.subtle 우선, 없으면 순수 JS) ---------------- */
  function utf8Bytes(str) {
    var out = [], i, c;
    for (i = 0; i < str.length; i++) {
      c = str.charCodeAt(i);
      if (c < 0x80) out.push(c);
      else if (c < 0x800) { out.push(0xC0 | (c >> 6), 0x80 | (c & 63)); }
      else if (c >= 0xD800 && c <= 0xDBFF && i + 1 < str.length) {
        var c2 = str.charCodeAt(++i), cp = 0x10000 + ((c - 0xD800) << 10) + (c2 - 0xDC00);
        out.push(0xF0 | (cp >> 18), 0x80 | ((cp >> 12) & 63), 0x80 | ((cp >> 6) & 63), 0x80 | (cp & 63));
      } else { out.push(0xE0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63)); }
    }
    return out;
  }
  var K256 = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
  ];
  C.sha256sync = function (str) {
    var bytes = utf8Bytes(String(str));
    var l = bytes.length, bitLen = l * 8;
    bytes.push(0x80);
    while (bytes.length % 64 !== 56) bytes.push(0);
    var hi = Math.floor(bitLen / 0x100000000), lo = bitLen >>> 0;
    bytes.push((hi >>> 24) & 255, (hi >>> 16) & 255, (hi >>> 8) & 255, hi & 255, (lo >>> 24) & 255, (lo >>> 16) & 255, (lo >>> 8) & 255, lo & 255);
    var H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
    var w = new Array(64);
    function rr(x, n) { return (x >>> n) | (x << (32 - n)); }
    for (var i = 0; i < bytes.length; i += 64) {
      for (var j = 0; j < 16; j++) w[j] = (bytes[i + j * 4] << 24) | (bytes[i + j * 4 + 1] << 16) | (bytes[i + j * 4 + 2] << 8) | bytes[i + j * 4 + 3];
      for (j = 16; j < 64; j++) {
        var s0 = rr(w[j - 15], 7) ^ rr(w[j - 15], 18) ^ (w[j - 15] >>> 3);
        var s1 = rr(w[j - 2], 17) ^ rr(w[j - 2], 19) ^ (w[j - 2] >>> 10);
        w[j] = (w[j - 16] + s0 + w[j - 7] + s1) | 0;
      }
      var a = H[0], b = H[1], c = H[2], d = H[3], e = H[4], f = H[5], g = H[6], h = H[7];
      for (j = 0; j < 64; j++) {
        var S1 = rr(e, 6) ^ rr(e, 11) ^ rr(e, 25), ch = (e & f) ^ (~e & g), t1 = (h + S1 + ch + K256[j] + w[j]) | 0;
        var S0 = rr(a, 2) ^ rr(a, 13) ^ rr(a, 22), maj = (a & b) ^ (a & c) ^ (b & c), t2 = (S0 + maj) | 0;
        h = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
      }
      H[0] = (H[0] + a) | 0; H[1] = (H[1] + b) | 0; H[2] = (H[2] + c) | 0; H[3] = (H[3] + d) | 0;
      H[4] = (H[4] + e) | 0; H[5] = (H[5] + f) | 0; H[6] = (H[6] + g) | 0; H[7] = (H[7] + h) | 0;
    }
    var out = '';
    for (i = 0; i < 8; i++) out += ('00000000' + (H[i] >>> 0).toString(16)).slice(-8);
    return out;
  };
  C.sha256 = function (str) {
    try {
      if (window.crypto && window.crypto.subtle && window.crypto.subtle.digest && window.TextEncoder) {
        return window.crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(str))).then(function (buf) {
          var u = new Uint8Array(buf), h = '';
          for (var i = 0; i < u.length; i++) h += ('0' + u[i].toString(16)).slice(-2);
          return h;
        }, function () { return C.sha256sync(str); });
      }
    } catch (e) {}
    return Promise.resolve(C.sha256sync(str));
  };
  C.newSalt = function () {
    try {
      if (window.crypto && window.crypto.getRandomValues) {
        var u = new Uint8Array(16); window.crypto.getRandomValues(u); var s = '';
        for (var i = 0; i < u.length; i++) s += ('0' + u[i].toString(16)).slice(-2);
        return s;
      }
    } catch (e) {}
    return C.sha256sync('salt:' + Math.random() + ':' + Date.now()).slice(0, 32);
  };
  /* 아이디 → 계정 키 (동기, 결정적) */
  C.ukey = function (id) { return 'u_' + C.sha256sync('together:' + String(id || '').trim().toLowerCase()).slice(0, 20); };

  /* ---------------- 모달/시트 히스토리 스택 + 뒤로가기(popstate) 스마트 처리 ---------------- */
  /* 열 때 history.pushState 1회 · 뒤로가기: 일반=즉시 닫힘, dirty=확인 한 번(계속 작성 시 히스토리 복구) */
  C._layers = [];
  C._histSeq = 0;
  C._ignorePop = 0;
  /* 1225-97: 확인 팝업처럼 다른 레이어 위에 겹쳐 열린 레이어를 닫을 때, 그 뒤로가기가 끝난 다음
     이어서 되돌려야 하는 히스토리 seq 목록 (예: 뷰어 위 확인 팝업 → 팝업·뷰어 모두 닫음) */
  C._pendingRelease = [];
  C._hasLayer = function (id) {
    for (var i = 0; i < C._layers.length; i++) if (C._layers[i].id === id) return true;
    return false;
  };
  C.topLayer = function () { return C._layers.length ? C._layers[C._layers.length - 1] : null; };
  C.pushLayer = function (layer) {
    C._layers.push(layer);
    try {
      if (window.history && window.history.pushState) {
        layer.seq = ++C._histSeq;
        window.history.pushState({ tgModal: layer.id, seq: layer.seq }, '');
        layer.histOk = true;
      }
    } catch (e) {}
  };
  C.dropLayer = function (id) {
    for (var i = C._layers.length - 1; i >= 0; i--) {
      if (!id || C._layers[i].id === id) return C._layers.splice(i, 1)[0];
    }
    return null;
  };
  C._releaseHistory = function (layer) {
    if (!layer || !layer.histOk) return;
    layer.histOk = false;
    try {
      /* 이 레이어가 쌓은 히스토리 엔트리가 아직 맨 위일 때만 되돌린다 */
      if (window.history && window.history.state && window.history.state.seq === layer.seq) { C._ignorePop++; window.history.back(); }
      /* 1225-97: 위에 다른 레이어 엔트리가 남아 맨 위가 아니면 — 그 뒤로가기가 끝난 뒤 이어서 되돌린다 */
      else if (window.history && window.history.state) { C._pendingRelease.push(layer.seq); if (C._pendingRelease.length > 12) C._pendingRelease.shift(); }
    } catch (e) {}
  };
  /* ---------------- 탭 뒤로가기 가드 (모달 없음 → 다른 탭은 홈으로 · 홈은 2번 뒤로가면 종료) ---------------- */
  C._guard = { armed: false, at: 0, timer: 0 };
  C.resetGuard = function () {
    if (C._guard.timer) { try { clearTimeout(C._guard.timer); } catch (e) {} }
    C._guard.armed = false; C._guard.timer = 0; C._guard.at = 0;
  };
  /* 현재 히스토리 맨 위에 가드 엔트리가 없으면 푸시 (모달/시트 열린 상태에선 레이어가 가드 역할) */
  C.pushGuard = function () {
    try {
      if (!window.history || !window.history.pushState) return false;
      if (C._layers.length) return false;
      if (window.history.state && window.history.state.tgGuard) return false;
      C._histSeq++;
      window.history.pushState({ tgGuard: true, seq: C._histSeq }, '');
      return true;
    } catch (e) { return false; }
  };
  C.ensureGuard = function () { return C.pushGuard(); };
  C._onPopState = function () {
    if (C._ignorePop > 0) {
      C._ignorePop--;
      /* 1225-97: 겹쳐 닫은 레이어의 히스토리도 이어서 정리 (seq 일치 시에만) */
      try {
        var pst = window.history && window.history.state;
        if (pst && C._pendingRelease && C._pendingRelease.length) {
          var pix = C._pendingRelease.indexOf(pst.seq);
          if (pix >= 0) { C._pendingRelease.splice(pix, 1); C._ignorePop++; window.history.back(); }
        }
      } catch (e) {}
      return;
    } // 프로그램이 닫으며 되돌린 히스토리 — 무시
    var layer = C.topLayer();
    if (layer) {
      layer.histOk = false;
      if (layer.dirty && layer.dirty()) {
        /* 저장 안 된 입력이 있음 → 닫지 않고 확인창. 히스토리는 다시 쌓아 팝업을 유지한다 */
        try {
          if (window.history && window.history.pushState) { layer.seq = ++C._histSeq; window.history.pushState({ tgModal: layer.id, seq: layer.seq }, ''); layer.histOk = true; }
        } catch (e) {}
        if (layer.askClose) { try { layer.askClose(); } catch (e) {} }
        return;
      }
      C.dropLayer(layer.id);
      if (layer.close) { try { layer.close(true); } catch (e) {} }
      return;
    }
    /* 팝업 없음 — 1) 다른 탭이면 홈으로  2) 홈이면 1번째 토스트 · 2.5초 내 2번째면 종료 통과 */
    var tab = (C.ui && C.ui.tab) || 'home';
    if (tab !== 'home') {
      C.resetGuard();
      try { if (C.app && C.app.go) C.app.go('home'); } catch (e) {}
      C.pushGuard();
      return;
    }
    var now = Date.now();
    if (C._guard.armed && (now - C._guard.at) <= 2500) {
      C.resetGuard();
      /* 두 번째 뒤로가기 → 가드 재-push 없이 그대로 뒤로(앱 종료) */
      try { if (window.history && window.history.back) window.history.back(); } catch (e) {}
      return;
    }
    C._guard.armed = true; C._guard.at = now;
    if (C._guard.timer) { try { clearTimeout(C._guard.timer); } catch (e) {} }
    C._guard.timer = setTimeout(function () { C._guard.armed = false; C._guard.timer = 0; }, 2500);
    C.toast('뒤로가기를 한 번 더 누르면 종료됩니다.', 'info');
    C.pushGuard();
  };
  try { if (window.addEventListener) window.addEventListener('popstate', C._onPopState); } catch (e) {}

  /* ---------------- 토스트 / 배너 / 모달 ---------------- */
  C.toast = function (msg, kind) {
    var root = C.$('toastRoot'); if (!root) return;
    while (root.children.length >= 3) root.removeChild(root.firstChild);
    var d = document.createElement('div');
    d.className = 'toast ' + (kind || 'info');
    d.textContent = msg;
    root.appendChild(d);
    setTimeout(function () { d.classList.add('out'); setTimeout(function () { d.remove(); }, 320); }, 2600);
  };
  var bannerTimer = null;
  C.showBanner = function (kind, html) {
    var b = C.$('banner'); if (!b) return;
    b.className = 'banner ' + kind;
    b.innerHTML = html + '<button class="banner-x" aria-label="닫기" onclick="TG.hideBanner()">✕</button>';
    b.style.display = 'block';
  };
  C.hideBanner = function () { var b = C.$('banner'); if (!b) return; b.style.display = 'none'; b.innerHTML = ''; };
  C.modal = function (title, html, opts) {
    opts = opts || {};
    var root = C.$('modalRoot'); if (!root) return;
    C._modalOnClose = typeof opts.onClose === 'function' ? opts.onClose : null;
    root.innerHTML = '<div class="modal-bg modal-enter" onclick="if(event.target===this)TG.closeModal()">' +
      '<div class="modal-box modal-enter' + (opts.wide ? ' wide' : '') + '"' + (opts.id ? ' id="' + C.esc(opts.id) + '"' : '') + ' role="dialog" aria-modal="true">' +
      '<div class="modal-head"><h3>' + C.esc(title) + '</h3><button class="icon-btn modal-x" aria-label="닫기" onclick="TG.closeModal()">✕</button></div>' +
      '<div class="modal-body">' + html + '</div></div></div>';
    document.body.classList.add('modal-open');
    if (!C._hasLayer('modal')) {
      C.pushLayer({ id: 'modal', dirty: opts.dirty || null, close: function () { C._closeModalNow(); } });
    }
  };
  C._closeModalNow = function () {
    var root = C.$('modalRoot'); if (root) root.innerHTML = '';
    document.body.classList.remove('modal-open');
    var fn = C._modalOnClose; C._modalOnClose = null;
    if (fn) { try { fn(); } catch (e) {} }
  };
  C.closeModal = function () {
    var layer = C.dropLayer('modal');
    if (layer) C._releaseHistory(layer);
    C._closeModalNow();
  };
  /* 1225-97: 인앱 확인 팝업 — opts { title, ok, cancel, okClass } 로 문구·버튼 이름을 바꿀 수 있다 (기본 확인/취소/확인) */
  C.confirmBox = function (msg, onOk, opts) {
    opts = opts || {};
    var title = opts.title || '확인';
    var okText = opts.ok || '확인';
    var cancelText = opts.cancel || '취소';
    var okCls = opts.okClass || 'btn danger';
    C.modal(title, '<p class="confirm-msg">' + C.esc(msg) + '</p><div class="modal-actions"><button class="btn ghost" id="confirmCancel" onclick="TG.closeModal()">' + C.esc(cancelText) + '</button><button class="btn ' + okCls + '" id="confirmOk">' + C.esc(okText) + '</button></div>');
    var b = C.$('confirmOk'); if (b) b.onclick = function () { C.closeModal(); onOk(); };
  };

  /* ---------------- 앱 설치 (PWA): beforeinstallprompt 캡처 + 브라우저별 안내 ---------------- */
  C.install = (function () {
    var I = { deferred: null, installed: false };
    I.isStandalone = function () {
      try { if (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) return true; } catch (e) {}
      try { if (window.navigator && window.navigator.standalone === true) return true; } catch (e) {}
      return false;
    };
    I.isInstalled = function () { return I.installed || I.isStandalone(); };
    /* 설치된 앱(standalone·appinstalled)에서는 헤더·로그인·모든 설치 버튼을 완전히 숨깁니다 */
    I.applyVisibility = function () {
      var hide = I.isInstalled();
      try {
        if (document.documentElement) document.documentElement.classList.toggle('installed-app', hide);
        var els = document.querySelectorAll('#installBtnTop, .install-top-btn, .gate-install, .install-btn, .install-done');
        for (var i = 0; i < els.length; i++) els[i].style.display = hide ? 'none' : '';
      } catch (e) {}
      return hide;
    };
    I._onPrompt = function (ev) {
      try { ev.preventDefault(); } catch (e) {}
      I.deferred = ev;
    };
    I._onInstalled = function () {
      I.installed = true; I.deferred = null;
      I.applyVisibility();
      C.toast('📲 앱이 설치되었습니다! 홈 화면에서 열 수 있어요.', 'success');
      try {
        var shell = document.getElementById('appShell');
        var gate = document.getElementById('authGate');
        if (shell && shell.style.display !== 'none' && C.app && C.app.render) C.app.render();
        else if (gate && gate.style.display !== 'none' && C.auth && C.auth.renderGate) C.auth.renderGate('login');
      } catch (e) {}
    };
    try { if (window.addEventListener) { window.addEventListener('beforeinstallprompt', I._onPrompt); window.addEventListener('appinstalled', I._onInstalled); } } catch (e) {}
    try { if (window.matchMedia) { var mq = window.matchMedia('(display-mode: standalone)'); if (mq && mq.addEventListener) mq.addEventListener('change', function () { I.applyVisibility(); }); } } catch (e) {}
    try { if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { I.applyVisibility(); }); else I.applyVisibility(); } catch (e) {}
    I.detect = function (ua) {
      ua = String(ua == null ? ((window.navigator && window.navigator.userAgent) || '') : ua);
      if (C.link && C.link.detectInapp && C.link.detectInapp(ua)) return 'inapp';
      if (/iPhone|iPad|iPod/i.test(ua)) return 'ios';
      if (/SamsungBrowser/i.test(ua)) return 'samsung';
      if (/Android/i.test(ua)) return /Chrome/i.test(ua) ? 'chrome' : 'android';
      if (/Edg|Chrome|Chromium/i.test(ua)) return 'chrome';
      return 'other';
    };
    I.guideHtml = function (kind) {
      function step(t, b) { return '<div class="install-guide-item"><div class="install-guide-t">' + t + '</div><div class="install-guide-b">' + b + '</div></div>'; }
      if (kind === 'ios') {
        return '<div class="notice">아이폰·아이패드 <b>Safari</b>에서 설치하는 방법입니다.</div>' +
          step('1. 공유 버튼 누르기', 'Safari 아래쪽의 <b>공유</b> 버튼(↑가 든 상자 모양)을 누릅니다.') +
          step('2. 홈 화면에 추가', '메뉴에서 <b>홈 화면에 추가</b>를 선택한 뒤 <b>추가</b>를 누릅니다.') +
          '<div class="foot-note">카카오톡·네이버 등 앱 안에서 열었다면 먼저 <b>크롬 / Safari로 열기</b>를 해 주세요.</div>';
      }
      if (kind === 'inapp') {
        return '<div class="notice">카카오톡 등 앱 안 브라우저에서는 설치 메뉴가 없을 수 있습니다.</div>' +
          step('1. 크롬으로 열기', '오른쪽 위 메뉴(⋯ 또는 ⋮)에서 <b>다른 브라우저로 열기</b> → <b>Chrome</b>을 선택합니다. (아이폰은 <b>Safari로 열기</b>)') +
          step('2. 크롬에서 설치', '크롬 오른쪽 위 <b>⋮</b> → <b>앱 설치</b> 또는 <b>홈 화면에 추가</b>를 누릅니다.') +
          '<div class="foot-note">주소를 직접 열어도 됩니다: ' + C.link.BASE.replace(/^https?:\/\//, '') + '</div>';
      }
      if (kind === 'samsung') {
        return '<div class="notice">삼성 인터넷에서 설치하는 방법입니다.</div>' +
          step('1. 메뉴 열기', '아래쪽 <b>≡</b> 메뉴를 누릅니다.') +
          step('2. 홈 화면에 추가', '<b>현재 페이지 추가</b> → <b>홈 화면</b>을 선택하고 <b>추가</b>를 누릅니다.') +
          '<div class="foot-note">크롬에서 <b>⋮ → 앱 설치</b>로 설치할 수도 있습니다.</div>';
      }
      if (kind === 'chrome' || kind === 'android') {
        return '<div class="notice">크롬에서 설치하는 방법입니다.</div>' +
          step('1. 메뉴 열기', '오른쪽 위 <b>⋮</b>(점 세 개)를 누릅니다.') +
          step('2. 앱 설치', '<b>앱 설치</b> 또는 <b>홈 화면에 추가</b>를 선택하고 <b>설치</b>를 누릅니다.') +
          '<div class="foot-note">한 번 설치하면 홈 화면 아이콘으로 앱처럼 열립니다.</div>';
      }
      return '<div class="notice">브라우저 메뉴에서 홈 화면에 추가하면 앱처럼 열립니다.</div>' +
        step('크롬', '오른쪽 위 <b>⋮</b> → <b>앱 설치</b> 또는 <b>홈 화면에 추가</b>') +
        step('아이폰 Safari', '<b>공유</b> → <b>홈 화면에 추가</b>') +
        step('인앱 브라우저(카톡 등)', '메뉴에서 <b>크롬으로 열기</b> 후 설치') +
        '<div class="foot-note">이미 홈 화면에서 앱으로 열고 있다면 <b>설치됨</b> 상태입니다.</div>';
    };
    I.showGuide = function () {
      C.modal('📲 앱으로 설치하기', I.guideHtml(I.detect()));
    };
    /* 큰 버튼(홈·관리) 제거 — 헤더·로그인에는 작은 아이콘만. 설치된 앱에서는 빈 문자열로 숨깁니다. */
    I.btnHtml = function (cls, id) {
      if (I.isInstalled()) return '';
      return '<button type="button" class="btn install-btn' + (cls ? ' ' + cls : '') + '"' + (id ? ' id="' + id + '"' : '') + ' onclick="TG.install.prompt()">📲 앱으로 설치</button>';
    };
    I.iconHtml = function (id) {
      if (I.isInstalled()) return '';
      return '<button type="button" class="icon-btn install-top-btn"' + (id ? ' id="' + id + '"' : '') + ' title="앱으로 설치" aria-label="앱으로 설치" onclick="TG.install.prompt()">📲</button>';
    };
    I.gateHtml = function (id) {
      if (I.isInstalled()) return '';
      return '<button type="button" class="gate-install-link install-top-btn"' + (id ? ' id="' + id + '"' : '') + ' title="앱으로 설치" aria-label="앱으로 설치" onclick="TG.install.prompt()">📲 앱으로 설치</button>';
    };
    I.prompt = async function () {
      if (I.isInstalled()) { C.toast('이미 앱으로 설치되어 있습니다.', 'info'); return; }
      var d = I.deferred;
      if (d) {
        I.deferred = null;
        try {
          d.prompt();
          var ch = await d.userChoice;
          if (ch && ch.outcome === 'accepted') C.toast('설치를 진행합니다…', 'success');
          else C.toast('설치를 취소했습니다. 나중에 다시 설치할 수 있어요.', 'info');
        } catch (e) { I.showGuide(); }
        return;
      }
      I.showGuide();
    };
    return I;
  })();

  /* ---------------- 역할 ---------------- */
  C.ROLE_LABEL = { owner: '오너', admin: '관리자', officer: '임원', member: '부서원' };
  C.ROLE_ICON = { owner: '👑', admin: '🛡️', officer: '✨', member: '🙂' };
  C.roleName = function (r) { return C.ROLE_LABEL[r] || r || '부서원'; };
  C.roleBadge = function (r) { return '<span class="badge role-' + C.esc(r) + '">' + (C.ROLE_ICON[r] || '') + ' ' + C.esc(C.roleName(r)) + '</span>'; };

  /* ---------------- Firebase REST ---------------- */
  C.api = async function (path, method, body, extraOpt) {
    var url = C.FB + '/' + path + '.json';
    var opt = { method: method || 'GET', cache: 'no-store' };
    /* 1225-102: 호출자가 keepalive 등 fetch 옵션을 덧붙일 수 있다 (백그라운드 전환 시 기도 기록 동기화) */
    if (extraOpt && typeof extraOpt === 'object') {
      for (var xk in extraOpt) { if (Object.prototype.hasOwnProperty.call(extraOpt, xk) && xk !== 'method' && xk !== 'body' && xk !== 'headers') opt[xk] = extraOpt[xk]; }
    }
    if (body !== undefined && method !== 'GET' && method !== 'DELETE') {
      opt.headers = { 'Content-Type': 'application/json' };
      opt.body = JSON.stringify(body);
    }
    var ctrl = null, timer = null;
    try { if (window.AbortController) { ctrl = new AbortController(); opt.signal = ctrl.signal; timer = setTimeout(function () { ctrl.abort(); }, 10000); } } catch (e) {}
    var r;
    try { r = await fetch(url, opt); }
    catch (e) {
      var ne = new Error(e && e.name === 'AbortError' ? '서버 응답 시간이 초과되었습니다.' : '네트워크에 연결할 수 없습니다.');
      ne.code = 'DB_NET'; throw ne;
    } finally { if (timer) clearTimeout(timer); }
    if (r.status === 401 || r.status === 403) {
      var ae = new Error('데이터베이스 접근 권한이 없습니다 (' + r.status + ')');
      ae.code = 'DB_AUTH'; ae.status = r.status; throw ae;
    }
    if (!r.ok) {
      var se = new Error('서버 오류 (' + r.status + ')'); se.code = 'DB_ERR'; se.status = r.status; throw se;
    }
    try { return await r.json(); } catch (e) { return null; }
  };
  C.handleDbError = function (e) {
    if (!e) return;
    if (e.code === 'DB_AUTH') {
      C.showBanner('warn', '🔒 <b>Firebase 데이터베이스 접근이 거부되었습니다 (' + (e.status || 401) + ')</b> — 관리 탭의 <b>보안 규칙 안내</b>에 있는 <code>together_*</code> 규칙을 Firebase 콘솔에 추가하면 저장할 수 있습니다. 기존 <code>church_*</code> 규칙은 그대로 두세요.');
    } else if (e.code === 'DB_NET') {
      C.showBanner('err', '📡 <b>네트워크 오류</b> — ' + C.esc(e.message) + ' 저장하지 못했습니다. 연결을 확인한 뒤 다시 시도해 주세요.');
    } else {
      C.showBanner('err', '⚠️ ' + C.esc(e.message || '오류가 발생했습니다.'));
    }
  };

  /* 로컬 상태 & 캐시 */
  function ensureBase(top) {
    if (top === 'together_mission_config') return TG.data[top];
    if (top === 'together_meta') return TG.data[top] || (TG.data[top] = {});
    return TG.data[top] || (TG.data[top] = {});
  }
  function setDeep(obj, segs, val) {
    var cur = obj;
    for (var i = 0; i < segs.length - 1; i++) {
      if (cur[segs[i]] == null || typeof cur[segs[i]] !== 'object') cur[segs[i]] = {};
      cur = cur[segs[i]];
    }
    if (val === null || val === undefined) delete cur[segs[segs.length - 1]];
    else cur[segs[segs.length - 1]] = C.clone(val);
  }
  function delDeep(obj, segs) { if (!obj || typeof obj !== 'object') return; setDeep(obj, segs, null); }
  /* 1225-55: Firebase RTDB PATCH 와 같은 얕은(shallow) multi-path 반영 — 키에 '/' 가 있으면 그 경로의 값을 통째로 교체한다 */
  function applyPatch(base, segs, patch) {
    if (!patch || typeof patch !== 'object') return;
    var node = base;
    for (var i = 0; i < segs.length; i++) {
      if (!node || typeof node !== 'object') return;
      if (node[segs[i]] == null || typeof node[segs[i]] !== 'object') node[segs[i]] = {};
      node = node[segs[i]];
    }
    for (var k in patch) {
      if (!Object.prototype.hasOwnProperty.call(patch, k)) continue;
      var ks = String(k).split('/').filter(Boolean);
      if (ks.length) setDeep(node, ks, patch[k]);
    }
  }
  function mergeDeep(obj, segs, patch) {
    if (segs.length === 0) {
      for (var k in patch) {
        if (patch[k] === null) { delete obj[k]; continue; }
        if (patch[k] && typeof patch[k] === 'object' && !Array.isArray(patch[k])) {
          if (!obj[k] || typeof obj[k] !== 'object') obj[k] = {};
          mergeDeep(obj[k], [], patch[k]);
        } else obj[k] = C.clone(patch[k]);
      }
      return;
    }
    var cur = obj;
    for (var i = 0; i < segs.length - 1; i++) {
      if (cur[segs[i]] == null || typeof cur[segs[i]] !== 'object') cur[segs[i]] = {};
      cur = cur[segs[i]];
    }
    var last = segs[segs.length - 1];
    if (cur[last] == null || typeof cur[last] !== 'object') cur[last] = {};
    mergeDeep(cur[last], [], patch);
  }
  function saveCache() {
    var c = C.lsGet('together_cache', {});
    for (var i = 0; i < C.PATHS.length; i++) c[C.PATHS[i]] = C.data[C.PATHS[i]];
    C.lsSet('together_cache', c);
    C.dataVersion++; // 로컬 데이터 변경 표시 — 배치 렌더가 중복 렌더를 걸러낸다
  }
  /* localStorage 캐시를 메모리로 즉시 복원 (새로고침 시 로딩 화면 없이 바로 렌더하기 위함) */
  C.applyCache = function () {
    var cache = C.lsGet('together_cache', {}) || {};
    for (var i = 0; i < C.PATHS.length; i++) {
      var p = C.PATHS[i];
      if (cache[p] !== undefined) C.data[p] = cache[p];
      if (C.data[p] == null && p !== 'together_mission_config') C.data[p] = {};
    }
    return cache;
  };
  C.applyLocal = function (sub, method, val, key) {
    var segs = String(sub).split('/').filter(Boolean), top = segs[0];
    if (C.PATHS.indexOf(top) < 0) return;
    /* 1225-95: 로컬 변경 순번 — 이 시점 이전에 시작된 서버 GET 응답이 로컬 변경을 덮지 않게 */
    C._localSeq = (C._localSeq || 0) + 1;
    C._topLocalSeq[top] = C._localSeq;
    if (top === 'together_mission_config') {
      if (method === 'PUT') {
        if (segs.length === 1) { TG.data[top] = val == null ? null : C.clone(val); saveCache(); return; }
        if (!TG.data[top] || typeof TG.data[top] !== 'object') TG.data[top] = {};
        setDeep(TG.data[top], segs.slice(1), val); saveCache(); return;
      }
      /* 1225-65: together_mission_config 하위 DELETE 도 로컬 캐시에 즉시 반영 (정산 기록 삭제 등) */
      if (method === 'DELETE') {
        if (segs.length === 1) TG.data[top] = null;
        else if (TG.data[top] && typeof TG.data[top] === 'object') delDeep(TG.data[top], segs.slice(1));
        saveCache(); return;
      }
      applyPatch(TG.data[top] || (TG.data[top] = {}), segs.slice(1), val);
      saveCache(); return;
    }
    var base = ensureBase(top);
    if (method === 'PUT') { if (segs.length === 1) TG.data[top] = val == null ? {} : C.clone(val); else setDeep(base, segs.slice(1), val); }
    else if (method === 'PATCH') applyPatch(base, segs.slice(1), val);
    else if (method === 'DELETE') { if (segs.length === 1) TG.data[top] = {}; else delDeep(base, segs.slice(1)); }
    else if (method === 'POST') setDeep(base, segs.slice(1).concat(key), val);
    saveCache();
  };
  /* ---------------- 렌더 배치: 같은 프레임에 한 번만, 같은 데이터로 이미 그렸으면 생략 ---------------- */
  C.dataVersion = 0;
  C._renderedVersion = 0;
  C._rafId = 0;
  C._rafType = '';
  C._rafFns = [];
  C.requestRender = function (fn) {
    if (typeof fn === 'function' && C._rafFns.indexOf(fn) < 0) C._rafFns.push(fn);
    if (C._rafId) return;
    var run = function () {
      C._rafId = 0; C._rafType = '';
      var fns = C._rafFns; C._rafFns = [];
      if (!fns.length) return;
      if (C._renderedVersion === C.dataVersion) return; // 이미 같은 데이터로 렌더됨 → 중복 render() 생략
      for (var i = 0; i < fns.length; i++) { try { fns[i](); } catch (e) {} }
      C._renderedVersion = C.dataVersion;
    };
    try {
      if (typeof window.requestAnimationFrame === 'function') { C._rafType = 'raf'; C._rafId = window.requestAnimationFrame(run) || 1; }
      else { C._rafType = 'timer'; C._rafId = setTimeout(run, 16); }
    } catch (e) { run(); }
  };
  C.flushRender = function () {
    if (!C._rafId) return;
    try {
      if (C._rafType === 'raf' && window.cancelAnimationFrame) window.cancelAnimationFrame(C._rafId);
      else clearTimeout(C._rafId);
    } catch (e) {}
    C._rafId = 0; C._rafType = '';
    var fns = C._rafFns; C._rafFns = [];
    if (!fns.length) return;
    if (C._renderedVersion === C.dataVersion) return;
    for (var i = 0; i < fns.length; i++) { try { fns[i](); } catch (e) {} }
    C._renderedVersion = C.dataVersion;
  };
  /* DB 쓰기 뒤 파생 화면 동기화 훅 (미션 탭이 등록) + 기본 현재 화면 새로고침 */
  C.onDataChanged = null;
  C.onDataHooks = [];
  /* 쓰기 직후 현재 화면을 다시 그린다 (미션 탭은 열린 시트까지 refreshViews 가 담당) */
  C.refreshUI = function () {
    try {
      if (!(C.auth && C.auth.me && C.auth.me())) return;
      if (C.ui && C.ui.tab === 'mission' && C.missions && C.missions.refreshViews) { C.missions.refreshViews(); return; }
      if (C.app && C.app.render) C.app.render();
    } catch (e) {}
  };
  C._notifyData = function (sub) {
    var handled = false;
    if (typeof C.onDataChanged === 'function') { try { handled = C.onDataChanged(sub) === true; } catch (e) {} }
    for (var i = 0; i < C.onDataHooks.length; i++) { try { C.onDataHooks[i](sub); } catch (e) {} }
    if (!handled) C.requestRender(C.refreshUI);
  };
  /* ---------------- 낙관적(즉시) DB 쓰기: 로컬 먼저 반영 → 서버 요청 → 실패 시 경로별 롤백 ---------------- */
  function pathGet(obj, segs) {
    var cur = obj;
    for (var i = 0; i < segs.length; i++) {
      if (cur == null || typeof cur !== 'object' || !(segs[i] in cur)) return undefined;
      cur = cur[segs[i]];
    }
    return cur;
  }
  function pathSet(obj, segs, val) {
    var cur = obj;
    for (var i = 0; i < segs.length - 1; i++) {
      if (cur[segs[i]] == null || typeof cur[segs[i]] !== 'object') cur[segs[i]] = {};
      cur = cur[segs[i]];
    }
    if (val === undefined || val === null) delete cur[segs[segs.length - 1]];
    else cur[segs[segs.length - 1]] = C.clone(val);
  }
  C._snapshotPath = function (sub) {
    var segs = String(sub).split('/').filter(Boolean), top = segs[0];
    if (C.PATHS.indexOf(top) < 0) return null;
    var rest = segs.slice(1);
    return { top: top, segs: rest, exists: C.data[top] !== undefined, val: C.clone(pathGet(C.data[top], rest)) };
  };
  C._restorePath = function (snap) {
    if (!snap) return;
    var top = snap.top;
    if (snap.segs.length === 0) {
      C.data[top] = snap.exists ? C.clone(snap.val) : (top === 'together_mission_config' ? null : {});
    } else {
      if (C.data[top] == null || typeof C.data[top] !== 'object') C.data[top] = {};
      pathSet(C.data[top], snap.segs, snap.val);
    }
    saveCache();
    C._notifyData(snap.segs.length ? [snap.top].concat(snap.segs).join('/') : snap.top);
  };
  function removeLocalKey(sub, key) {
    var segs = String(sub).split('/').filter(Boolean), top = segs[0];
    if (C.PATHS.indexOf(top) < 0) return;
    var cur = pathGet(C.data[top], segs.slice(1));
    if (cur && typeof cur === 'object' && key in cur) { delete cur[key]; saveCache(); }
  }
  C._dbFail = function (e) {
    try { C.handleDbError(e); } catch (e2) {}
    try {
      var msg = (e && e.code === 'DB_NET') ? '네트워크 오류로 저장하지 못했습니다. 이전 상태로 되돌렸습니다.' : '저장하지 못했습니다. 이전 상태로 되돌렸습니다.';
      C.toast(msg, 'error');
    } catch (e3) {}
  };
  C._dbWrite = function (method, sub, val) {
    /* 1225-103: 미션 오프라인 대기 큐 대상 경로(성경읽기·조각말씀·감사일기·기도 제목) — 기도 타이머는 1225-102 자체 큐 사용 */
    var mq = (C.missions && C.missions.mqIsEligible && C.missions.mqIsEligible(sub)) ? C.missions : null;
    var snap = method === 'POST' ? null : C._snapshotPath(sub);
    var tempKey = null;
    if (method === 'POST') {
      /* 1225-103: 오프라인에서 쓴 글은 tmpm_<cid> 임시 키로 목록에 즉시 보인다 */
      tempKey = (mq && mq.mqNewTempKey) ? mq.mqNewTempKey() : ('tmp_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7));
      C.applyLocal(sub, 'POST', val, tempKey);
    } else {
      C.applyLocal(sub, method === 'DEL' ? 'DELETE' : method, val);
    }
    C.hideBanner();
    C._notifyData(sub); // 0ms 즉시 UI 반영 (렌더는 다음 프레임 배치)
    /* 1225-103: 오프라인이면 서버 요청 없이 바로 대기 큐에 저장 — 화면·로컬 통계는 그대로 반영 */
    if (mq && mq.mqIsOffline && mq.mqIsOffline()) {
      try { mq.mqEnqueueWrite(method, sub, val, tempKey); } catch (eQ0) {}
      try { mq.mqAfterEnqueue(); } catch (eQ1) {}
      return Promise.resolve(method === 'POST' ? tempKey : undefined);
    }
    var req;
    if (method === 'DEL') req = C.api(sub, 'DELETE');
    else if (method === 'POST') req = C.api(sub, 'POST', val);
    else req = C.api(sub, method, val);
    C._pendingWrites = (C._pendingWrites || 0) + 1;
    function writeDone() { C._pendingWrites = Math.max(0, (C._pendingWrites || 1) - 1); }
    return req.then(function (res) {
      writeDone();
      if (method === 'POST') {
        var key = (res && res.name) || tempKey;
        if (key !== tempKey) {
          removeLocalKey(sub, tempKey);
          C.applyLocal(sub, 'POST', val, key);
          C._notifyData(sub);
        }
        return key;
      }
      return undefined;
    }, function (e) {
      writeDone();
      /* 1225-103: 네트워크 오류면 이전 상태로 되돌리지 않고 대기 큐에 보관 — 연결 복귀 시 자동 재전송 */
      if (mq && e && e.code === 'DB_NET') {
        try { mq.mqEnqueueWrite(method, sub, val, tempKey); } catch (eQ2) {}
        try { mq.mqAfterEnqueue(); } catch (eQ3) {}
        return method === 'POST' ? tempKey : undefined;
      }
      if (method === 'POST') { removeLocalKey(sub, tempKey); saveCache(); C._notifyData(sub); }
      else if (snap) C._restorePath(snap);
      C._dbFail(e);
      throw e;
    });
  };
  /* ---------------- 1225-95: 서버 재동기화 (옛 캐시 고착 버그 근본 수정) ----------------
     · 이 앱은 서버 데이터(together_mission_* 포함)를 부팅 때 C.db.load()로 한 번만 읽었다.
       앱을 오래 켜 둔 PWA(백그라운드 → 포그라운드 복귀), 미션 탭·시트 열기, 네트워크 복구 때는 다시 읽지 않아
       12/23 스냅샷 같은 옛 localStorage 캐시가 그대로 남아 다른 사람 글·미션 성공 횟수가 사라져 보였다.
     · C.db.refresh(key, paths) 는 C.api GET(cache:'no-store')으로 서버 최신값을 다시 읽어 바뀐 경로만 교체·캐시 갱신 후
       화면에 조용히 반영한다. 같은 경로의 동시 GET 은 합치고(_inflight), 같은 채널은 minGap 안에 반복 요청하지 않는다.
     · 네트워크 실패·빈 응답(null)이면 기존 데이터를 그대로 유지한다(화면이 비거나 되돌아가지 않음).
     · 서버 쓰기(PUT/PATCH/POST/DELETE)는 전혀 하지 않는다 — GET 만 한다. */
  function fetchPath(p) {
    if (C.db._inflight[p]) return C.db._inflight[p];
    var pr = C.api(p, 'GET').then(function (v) { return { p: p, v: v, ok: true }; }, function (e) { return { p: p, e: e, ok: false }; });
    C.db._inflight[p] = pr;
    pr.then(function () { if (C.db._inflight[p] === pr) delete C.db._inflight[p]; });
    return pr;
  }
  C.db = {
    get: function (sub) { return C.api(sub, 'GET'); },
    set: function (sub, val) { return C._dbWrite('PUT', sub, val); },
    patch: function (sub, val) { return C._dbWrite('PATCH', sub, val); },
    del: function (sub) { return C._dbWrite('DEL', sub); },
    post: function (sub, val) { return C._dbWrite('POST', sub, val); },
    load: async function (paths, opts) {
      opts = opts || {};
      var list = (Array.isArray(paths) && paths.length) ? paths : C.PATHS;
      var cache = C.lsGet('together_cache', {}) || {};
      // 첫 로딩이면 캐시를 먼저 메모리로 복원 (즉시 표시용) — 이후 재동기화는 메모리의 최신값을 건드리지 않는다
      if (!C.dataLoaded && !opts.noApplyCache) { try { cache = C.applyCache() || cache; } catch (eAC) {} }
      var startLocalSeq = C._localSeq || 0;
      var results = await Promise.all(list.map(fetchPath));
      var anyOk = false, firstErr = null, changed = false, changedPaths = [];
      results.forEach(function (r) {
        if (r.ok) {
          anyOk = true;
          /* 1225-95: GET 중에 생긴 로컬 쓰기(낙관적 반영)가 있으면 그 경로는 서버 응답으로 덮지 않는다 */
          if ((C._topLocalSeq[r.p] || 0) > startLocalSeq || (C._pendingWrites || 0) > 0) {
            r.skipped = true; C.db._lastPathSync[r.p] = Date.now(); return;
          }
          var cur = C.data[r.p], nv;
          if (r.p === 'together_mission_config') {
            nv = (r.v === undefined) ? null : r.v;
            if (nv == null && cur != null) nv = cur; // 빈 응답(null)이면 기존 값 유지
          } else if (r.v == null) {
            // 1225-95: 서버가 빈 응답(null)을 준 경우 이미 갖고 있는 데이터가 있으면 유지
            nv = (cur && typeof cur === 'object' && Object.keys(cur).length > 0) ? cur : {};
          } else {
            nv = (typeof r.v === 'object') ? r.v : {};
          }
          /* 1225-102: 아직 전송 안 된 기도 오프라인 대기 큐(임시 기록·미반영 시간)를 서버 응답으로 덮지 않게 합친다 */
          if (r.p === 'together_mission_prayer' && C.missions && C.missions.prMergeServerData) {
            try { nv = C.missions.prMergeServerData(nv); } catch (ePrayerMerge) {}
          }
          /* 1225-103: 다른 미션 오프라인 대기 큐(성경읽기·조각말씀·감사일기·기도 제목)도 서버 응답에 합친다 */
          if (C.missions && C.missions.mqMergeServerData && (r.p.indexOf('together_mission_') === 0 || r.p === 'together_meta')) {
            try { nv = C.missions.mqMergeServerData(r.p, nv); } catch (eMqMerge) {}
          }
          if (JSON.stringify(cur) !== JSON.stringify(nv)) {
            C.data[r.p] = nv; changed = true;
            if (changedPaths.indexOf(r.p) < 0) changedPaths.push(r.p);
          }
          cache[r.p] = C.data[r.p];
          C.db._lastPathSync[r.p] = Date.now();
        } else {
          // 1225-95: 네트워크 실패 등이면 기존 메모리 값 유지 (없을 때만 캐시 폴백)
          if (C.data[r.p] === undefined && cache[r.p] !== undefined) C.data[r.p] = cache[r.p];
          if (!firstErr) firstErr = r.e;
        }
      });
      if (anyOk) { C.dataLoaded = true; C.lsSet('together_cache', cache); }
      C.db._lastLoadAt = Date.now();
      if (opts.silent !== true) { if (firstErr) C.handleDbError(firstErr); else C.hideBanner(); }
      if (changed) {
        C.dataVersion++;
        if (opts.notify !== false) C._serverSyncNotify(changedPaths);
      }
      return results;
    },
    /* 채널(key) 단위 재동기화 — 실패·빈 응답은 조용히 무시하고 기존 데이터 유지, 쓰기 0 */
    refresh: function (key, paths, opts) {
      opts = opts || {};
      key = key || 'all';
      var list = (Array.isArray(paths) && paths.length) ? paths : C.PATHS;
      var gap = (opts.minGap != null) ? opts.minGap : C.db.REFRESH_MIN_GAP;
      if (C.db._refreshes[key]) return C.db._refreshes[key];
      var now = Date.now();
      if (!opts.force && C.db._lastRefresh[key] && (now - C.db._lastRefresh[key]) < gap) {
        return Promise.resolve({ ok: true, skipped: true, results: [] });
      }
      if ((C._pendingWrites || 0) > 0) {
        // 저장 요청이 끝난 뒤에 다시 시도 (낙관적 쓰기를 옛 서버값으로 덮지 않게)
        return new Promise(function (res) {
          var tries = 0;
          var t = setInterval(function () {
            if ((C._pendingWrites || 0) <= 0 || ++tries > 60) {
              clearInterval(t);
              res(C.db.refresh(key, paths, { force: true, minGap: 0 }));
            }
          }, 50);
        });
      }
      C.db._lastRefresh[key] = now;
      var pr = C.db.load(list, { silent: true, noApplyCache: true }).then(function (results) {
        delete C.db._refreshes[key];
        var okAny = !!(results && results.some(function (r) { return r.ok; }));
        var anySkipped = !!(results && results.some(function (r) { return r.skipped; }));
        if (okAny) C.db._lastRefresh[key] = anySkipped ? 0 : Date.now();
        return { ok: okAny, results: results || [] };
      }, function (e) {
        delete C.db._refreshes[key];
        return { ok: false, error: e, results: [] };
      });
      C.db._refreshes[key] = pr;
      return pr;
    }
  };
  C.db._inflight = {};
  C.db._refreshes = {};
  C.db._lastRefresh = {};
  C.db._lastPathSync = {};
  C.db._lastLoadAt = 0;
  C.db.REFRESH_MIN_GAP = 1000;
  /* 서버에서 데이터가 실제로 바뀌었을 때 현재 화면을 조용히 다시 그린다 (입력 중·모달 열림 보호) */
  C._serverSyncNotify = function (paths) {
    if (!(C.auth && C.auth.me && C.auth.me())) return;
    if (!(C.app && C.app._started)) return;
    try {
      if (C.missions && C.missions.onServerUpdate) {
        C.missions.onServerUpdate(paths || []);
        if (C.ui && C.ui.tab === 'mission') return;
      }
    } catch (e) {}
    try { if (C.app && C.app.refresh) C.app.refresh(); } catch (e) {}
  };
  /* 1225-95: 앱 포그라운드 복귀·네트워크 복구 시 전체 서버 데이터를 최신으로 (GET만) */
  C.foregroundRefresh = function (force) {
    try { if (typeof document !== 'undefined' && document.visibilityState && document.visibilityState !== 'visible') return Promise.resolve(null); } catch (e) {}
    if (!(C.auth && C.auth.me && C.auth.me())) return Promise.resolve(null);
    if (!C.db || !C.db.refresh) return Promise.resolve(null);
    return C.db.refresh('all', C.PATHS, { minGap: force ? 0 : 2500 }).then(function (r) {
      /* 1225-108: 포그라운드 복귀 후 어제 체크한 기도 제목 자동 전체해제 */
      try { if (C.missions && C.missions.resetStalePrayerTitles) C.missions.resetStalePrayerTitles(); } catch (e) {}
      return r;
    });
  };
  /* ---------------- 1225-73: 수정 잠금 · updatedAt 충돌 감지 · 저장 전 1칸 백업 ----------------
     · together_edit_locks/<scope>/<id> = { by, byKey, at }  (하트비트 30초 · TTL 2분)
     · together_edit_backups/<scope>/<id> = { prev, savedBy, savedAt } (레코드별 1칸만 덮어씀)
     · ref 표기: 'monthly:2026-12' · 'member:m_d1_01' · 'fellowship:<id>' · 'event:<id>' · 'accounting:<id>'
     · 잠금/백업 경로는 together_cache(C.PATHS)에 넣지 않고 C.api 로 직접 읽고 쓴다. */
  C.editGuard = (function () {
    var G = {};
    G.TTL = 120000;
    G.HEARTBEAT_MS = 30000;
    var sessions = {};
    var pageHideBound = false;

    G.parseRef = function (ref) {
      var s = String(ref == null ? '' : ref), i = s.indexOf(':');
      if (i < 0) return { scope: 'misc', id: s };
      return { scope: s.slice(0, i), id: s.slice(i + 1) };
    };
    G.lockPath = function (ref) { var p = G.parseRef(ref); return 'together_edit_locks/' + p.scope + '/' + p.id; };
    G.backupPath = function (ref) { var p = G.parseRef(ref); return 'together_edit_backups/' + p.scope + '/' + p.id; };
    G.recordPath = function (ref) {
      var p = G.parseRef(ref), id = p.id;
      if (p.scope === 'member') return 'together_members/' + id;
      if (p.scope === 'fellowship') return 'together_fellowship/' + id;
      if (p.scope === 'event') return 'together_events/' + id;
      if (p.scope === 'accounting') return 'together_accounting/' + id;
      if (p.scope === 'monthly') return 'together_meta/monthly_fellowship/' + id;
      return null;
    };
    G.recordOf = function (ref) {
      var p = G.parseRef(ref);
      var root = C.data || {};
      if (p.scope === 'member') return (root.together_members || {})[p.id] || null;
      if (p.scope === 'fellowship') return (root.together_fellowship || {})[p.id] || null;
      if (p.scope === 'event') return (root.together_events || {})[p.id] || null;
      if (p.scope === 'accounting') return (root.together_accounting || {})[p.id] || null;
      if (p.scope === 'monthly') return (((root.together_meta || {}).monthly_fellowship || {})[p.id]) || null;
      return null;
    };
    G.me = function () {
      var m = (C.auth && C.auth.me) ? C.auth.me() : null;
      if (!m || !m.key) return null;
      return { key: m.key, name: m.name || m.id || '사용자' };
    };
    G.myKey = function () { var m = G.me(); return m ? m.key : ''; };
    G.isLockedByOther = function (lock, myKey, now) {
      if (!lock || typeof lock !== 'object' || !lock.byKey) return null;
      if (myKey && lock.byKey === myKey) return null;
      var at = Number(lock.at || 0);
      if (!at) return null;
      var t = (now == null) ? Date.now() : Number(now);
      if ((t - at) >= G.TTL) return null;
      return lock;
    };
    G.lockLabel = function (lock) { return '🔒 ' + ((lock && lock.by) || '다른 사용자') + '님 수정 중'; };
    G.getLock = function (ref) {
      return C.api(G.lockPath(ref), 'GET').then(function (v) { return (v && typeof v === 'object') ? v : null; }, function () { return null; });
    };
    G.getAllLocks = function () {
      return C.api('together_edit_locks', 'GET').then(function (v) { return (v && typeof v === 'object') ? v : {}; }, function () { return null; });
    };
    function lockFromAll(all, ref) {
      if (!all || typeof all !== 'object') return null;
      var p = G.parseRef(ref), cur = all;
      var segs = [p.scope, p.id];
      for (var i = 0; i < segs.length; i++) {
        if (cur == null || typeof cur !== 'object' || !(segs[i] in cur)) return null;
        cur = cur[segs[i]];
      }
      return (cur && typeof cur === 'object') ? cur : null;
    }
    G.isHeld = function (ref, byKey) {
      var s = sessions[ref];
      if (!s) return false;
      if (byKey && s.byKey !== byKey) return false;
      return true;
    };
    G.sessionBase = function (ref) {
      var s = sessions[ref]; return s ? Number(s.baseUpdatedAt || 0) : null;
    };
    function bindPageHide() {
      if (pageHideBound || typeof window === 'undefined' || !window.addEventListener) return;
      pageHideBound = true;
      window.addEventListener('pagehide', function () { G.releaseAll(true); });
    }
    G.acquire = function (ref, opts) {
      opts = opts || {};
      var me = G.me();
      if (!me) return Promise.resolve({ ok: false, reason: 'auth' });
      var held = sessions[ref];
      if (held && held.byKey === me.key) {
        if (opts.baseUpdatedAt != null) held.baseUpdatedAt = Number(opts.baseUpdatedAt || 0);
        return G.refresh(ref).then(function (res) { return res.ok ? { ok: true, lock: res.lock, session: held } : res; });
      }
      return G.getLock(ref).then(function (lock) {
        var other = G.isLockedByOther(lock, me.key, Date.now());
        if (other) return { ok: false, reason: 'locked', lock: other, label: G.lockLabel(other) };
        var now = Date.now();
        var payload = { by: me.name, byKey: me.key, at: now };
        return C.api(G.lockPath(ref), 'PUT', payload).then(function () {
          var s = { ref: ref, by: me.name, byKey: me.key, at: now, baseUpdatedAt: Number(opts.baseUpdatedAt || 0), timer: 0 };
          sessions[ref] = s;
          s.timer = setInterval(function () {
            if (sessions[ref] !== s) return;
            var t = Date.now(), next = { by: s.by, byKey: s.byKey, at: t };
            C.api(G.lockPath(ref), 'PUT', next).then(function () { if (sessions[ref] === s) s.at = t; }, function () {});
          }, G.HEARTBEAT_MS);
          bindPageHide();
          return { ok: true, lock: payload, session: s };
        }, function (err) { return { ok: false, reason: 'net', error: err }; });
      });
    };
    G.refresh = function (ref) {
      var s = sessions[ref];
      if (!s) return Promise.resolve({ ok: false, reason: 'no-session' });
      var t = Date.now(), payload = { by: s.by, byKey: s.byKey, at: t };
      return C.api(G.lockPath(ref), 'PUT', payload).then(function () {
        s.at = t; return { ok: true, lock: payload, session: s };
      }, function (err) { return { ok: false, reason: 'net', error: err }; });
    };
    G.ensure = function (ref, opts) {
      if (G.isHeld(ref)) return Promise.resolve({ ok: true });
      return G.acquire(ref, opts);
    };
    G.release = function (ref, opts) {
      opts = opts || {};
      var s = sessions[ref];
      if (!s) return Promise.resolve(false);
      if (s.timer) { try { clearInterval(s.timer); } catch (e) {} }
      delete sessions[ref];
      var path = G.lockPath(ref);
      if (opts.sync && typeof fetch === 'function') {
        try { fetch(C.FB + '/' + path + '.json', { method: 'DELETE', keepalive: true }); } catch (e) {}
        return Promise.resolve(true);
      }
      return C.api(path, 'DELETE').then(function () { return true; }, function () { return false; });
    };
    G.releaseAll = function (sync) {
      var keys = Object.keys(sessions);
      return Promise.all(keys.map(function (k) { return G.release(k, { sync: !!sync }); }));
    };
    G.checkConflict = function (ref, baseUpdatedAt) {
      var path = G.recordPath(ref);
      if (!path) return Promise.resolve({ conflict: false, remoteUpdatedAt: 0, baseUpdatedAt: Number(baseUpdatedAt || 0), remote: null });
      return C.api(path, 'GET').then(function (rec) {
        var remote = Number((rec && rec.updatedAt) || 0);
        var base = Number(baseUpdatedAt || 0);
        return { conflict: !!rec && remote > base, remoteUpdatedAt: remote, baseUpdatedAt: base, remote: rec || null };
      }, function () {
        return { conflict: false, remoteUpdatedAt: 0, baseUpdatedAt: Number(baseUpdatedAt || 0), remote: null, error: true };
      });
    };
    G.saveBackup = function (ref, prevRecord, me) {
      if (prevRecord == null || typeof prevRecord !== 'object') return Promise.resolve(false);
      me = me || G.me();
      var snap = { prev: C.clone(prevRecord), savedBy: (me && (me.name || me.id)) || '', savedAt: Date.now() };
      return C.api(G.backupPath(ref), 'PUT', snap).then(function () { return true; }, function () { return false; });
    };
    G.backupOf = function (ref) {
      return C.api(G.backupPath(ref), 'GET').then(function (v) { return v || null; }, function () { return null; });
    };
    G.promptConflict = function () {
      return new Promise(function (resolve) {
        if (typeof document === 'undefined' || !document.body) { resolve('cancel'); return; }
        var old = document.getElementById('egConflictOv'); if (old && old.parentNode) old.parentNode.removeChild(old);
        var ov = document.createElement('div');
        ov.id = 'egConflictOv'; ov.className = 'eg-conflict-ov';
        ov.innerHTML = '<div class="eg-conflict-box" role="dialog" aria-modal="true" aria-label="수정 충돌 확인">' +
          '<h3>다른 계정에서 먼저 수정했어요</h3>' +
          '<p id="egConflictMsg">다른 계정에서 먼저 수정된 내용이에요. 덮어쓰기 전에 새로고침할까요?</p>' +
          '<div class="eg-conflict-acts">' +
          '<button type="button" class="btn ghost" id="egConflictCancel">취소</button>' +
          '<button type="button" class="btn ghost" id="egConflictReload">새로고침</button>' +
          '<button type="button" class="btn primary" id="egConflictOverwrite">그래도 저장</button>' +
          '</div></div>';
        document.body.appendChild(ov);
        function fin(v) { if (ov.parentNode) ov.parentNode.removeChild(ov); resolve(v); }
        var c = ov.querySelector('#egConflictCancel'), r = ov.querySelector('#egConflictReload'), o = ov.querySelector('#egConflictOverwrite');
        if (c) c.onclick = function () { fin('cancel'); };
        if (r) r.onclick = function () { fin('reload'); };
        if (o) o.onclick = function () { fin('overwrite'); };
        ov.onclick = function (ev) { if (ev.target === ov) fin('cancel'); };
      });
    };
    G.markLocked = function (ref, lock) {
      if (typeof document === 'undefined' || !document.querySelectorAll) return;
      var els = document.querySelectorAll('[data-eg-ref]');
      for (var i = 0; i < els.length; i++) {
        var el = els[i];
        if (String(el.getAttribute('data-eg-ref') || '') !== String(ref)) continue;
        if (!el.hasAttribute('data-eg-label')) el.setAttribute('data-eg-label', String(el.textContent || '수정하기'));
        el.disabled = true; el.textContent = G.lockLabel(lock); el.classList.add('eg-locked'); el.setAttribute('data-eg-locked', '1');
      }
    };
    G.applyLocksToDom = function (all, root) {
      if (typeof document === 'undefined' || !document.querySelectorAll) return 0;
      var myKey = G.myKey(), now = Date.now(), scope = root && root.querySelectorAll ? root : document;
      var els = scope.querySelectorAll('[data-eg-ref]'), n = 0;
      for (var i = 0; i < els.length; i++) {
        var el = els[i], ref = String(el.getAttribute('data-eg-ref') || '');
        if (!ref) continue;
        var lock = G.isLockedByOther(lockFromAll(all, ref), myKey, now);
        if (lock) {
          if (!el.hasAttribute('data-eg-label')) el.setAttribute('data-eg-label', String(el.textContent || '수정하기'));
          el.disabled = true; el.textContent = G.lockLabel(lock); el.classList.add('eg-locked'); el.setAttribute('data-eg-locked', '1');
        } else {
          var was = el.getAttribute('data-eg-locked') === '1';
          el.removeAttribute('data-eg-locked'); el.classList.remove('eg-locked');
          if (was) el.textContent = el.getAttribute('data-eg-label') || '수정하기';
          el.disabled = el.getAttribute('data-eg-orig-disabled') === '1';
        }
        n++;
      }
      return n;
    };
    G.scan = function (root) {
      if (typeof document === 'undefined' || !document.querySelectorAll) return Promise.resolve(0);
      var scope = root && root.querySelectorAll ? root : document;
      var els = scope.querySelectorAll('[data-eg-ref]');
      if (!els.length) return Promise.resolve(0);
      return G.getAllLocks().then(function (all) {
        if (!all) return 0;
        return G.applyLocksToDom(all, scope);
      });
    };
    return G;
  })();

  /* ---------------- 1225-75: 내용 변경 이력 · 최근 50건 자동 정리 ----------------
     저장 위치: together_change_log/<scope>/<recordId>/<entryId>
     entry = { action:'create'|'update'|'delete'|'revert', by, byKey, at, title, diffs:[{field,label,before,after,truncated?}] }
     · 사진·base64·내부 메타(updatedAt 등)는 절대 넣지 않는다.
     · together_cache(C.PATHS)에는 넣지 않고 C.api 로 직접 읽고 쓴다.
     · log 실패는 저장 자체를 막지 않는다(규칙 미게시는 관리 탭에서 안내). */
  C.history = (function () {
    var H = {};
    H.PATH = 'together_change_log';
    H.MAX = 50;
    H.MAX_TEXT = 4000;
    H.VALUE_LIMIT = 6000;
    H.SCOPES = {
      fellowship: {
        label: '교제록', base: 'together_fellowship',
        fields: [
          ['date', '날짜'], ['title', '제목'], ['type', '교제록 종류'], ['officerType', '임원교제 종류'],
          ['people', '참석자'], ['place', '장소'], ['body', '교제 내용'], ['speaker', '강사'], ['topic', '말씀 주제'],
          ['cap', '사진 설명'], ['pray', '기도 부탁'], ['names', '형제 명단'], ['names2', '자매 명단'],
          ['org', '모임 이름'], ['meetType', '교제 유형'], ['design', '포스터 디자인'], ['theme', '포스터 색상']
        ],
        skip: ['id', 'photos', 'updatedAt', 'updatedBy', 'createdAt', 'author', 'authorKey', 'eventId', 'fellowshipId', 'officerTypeId', 'order']
      },
      monthly: {
        label: '월간교제', base: 'together_meta/monthly_fellowship',
        fields: [
          ['prevDept', '지난달 부서교제'], ['prevVisit', '지난달 부서심방'], ['curDept', '이번달 부서교제'],
          ['curVisit', '이번달 부서심방'], ['curOfficer', '이번달 임원교제'], ['notes', '특이사항 및 건의사항']
        ],
        skip: ['updatedAt', 'updatedBy', 'createdAt', 'author', 'authorKey', 'autoSnap']
      },
      event: {
        label: '일정', base: 'together_events',
        fields: [
          ['title', '일정 제목'], ['typeId', '일정 종류'], ['start', '시작일'], ['end', '종료일'], ['time', '시간'],
          ['place', '장소'], ['note', '메모'], ['fellowshipNote', '교제 내용'], ['fellowshipKind', '교제 분류'],
          ['district', '구역'], ['checklist', '체크리스트'], ['repeat', '반복'], ['repeatUntil', '반복 종료일']
        ],
        skip: ['id', 'updatedAt', 'updatedBy', 'createdAt', 'author', 'authorKey', 'fellowshipId', 'repeatKey']
      },
      member: {
        label: '부서원', base: 'together_members',
        fields: [
          ['name', '이름'], ['role', '역할'], ['gender', '성별'], ['phone', '전화번호'], ['birth', '생일'],
          ['district', '구역'], ['note', '메모'], ['userKey', '연결 계정'], ['duesType', '회비 유형'], ['duesTypeHistory', '회비 유형 이력'],
          ['active', '활성'], ['longAbsent', '장기결석'], ['longAbsentReason', '장기결석 사유']
        ],
        skip: ['id', 'order', 'createdAt', 'updatedAt', 'updatedBy', 'author', 'authorKey']
      },
      accounting: {
        label: '회계', base: 'together_accounting',
        fields: [
          ['type', '구분'], ['date', '날짜'], ['ledgerYm', '장부 월'], ['title', '내역'], ['amount', '금액'], ['memo', '메모']
        ],
        skip: ['id', 'authorKey', 'authorName', 'createdAt', 'updatedAt', 'updatedBy', 'source', 'duesRef']
      }
    };
    var labels = {};
    for (var sc in H.SCOPES) { if (!Object.prototype.hasOwnProperty.call(H.SCOPES, sc)) continue; labels[sc] = {}; H.SCOPES[sc].fields.forEach(function (f) { labels[sc][f[0]] = f[1]; }); }
    function isSkip(scope, field) {
      var m = H.SCOPES[scope]; if (!m) return true;
      if (String(field).charAt(0) === '_') return true;
      return (m.skip || []).indexOf(field) >= 0;
    }
    function isEmptyVal(v) {
      if (v == null || v === '') return true;
      if (Array.isArray(v)) return v.length === 0;
      if (typeof v === 'object') return Object.keys(v).length === 0;
      return false;
    }
    function isBlob(v) {
      if (typeof v === 'string') return /^data:image\//i.test(v) || /^data:application\//i.test(v);
      return false;
    }
    function stable(v) {
      if (isEmptyVal(v)) return '';
      if (typeof v !== 'object') return String(v);
      try { return JSON.stringify(v, function (k, val) {
        if (val && typeof val === 'object' && !Array.isArray(val)) {
          var o = {}; Object.keys(val).sort().forEach(function (k2) { o[k2] = val[k2]; }); return o;
        }
        return val;
      }); } catch (e) { return String(v); }
    }
    function sameVal(a, b) { return stable(a) === stable(b); }
    function capVal(v) {
      if (v === undefined) return { v: null, t: false };
      if (typeof v === 'string' && v.length > H.MAX_TEXT) return { v: v.slice(0, H.MAX_TEXT), t: true };
      try { var j = JSON.stringify(v); if (j && j.length > H.VALUE_LIMIT) return { v: null, t: true, skip: true }; } catch (e) { return { v: null, t: true, skip: true }; }
      return { v: C.clone(v), t: false };
    }
    H.labelOf = function (scope, field) { return (labels[scope] && labels[scope][field]) || field; };
    H.computeDiffs = function (scope, action, before, after) {
      var m = H.SCOPES[scope]; if (!m) return [];
      var b = (before && typeof before === 'object') ? before : {};
      var a = (after && typeof after === 'object') ? after : {};
      var order = m.fields.map(function (f) { return f[0]; });
      var extra = {};
      [b, a].forEach(function (rec) {
        Object.keys(rec).forEach(function (k) {
          if (order.indexOf(k) < 0 && !isSkip(scope, k) && !isBlob(rec[k]) && !isEmptyVal(rec[k])) extra[k] = 1;
        });
      });
      var fields = order.concat(Object.keys(extra).sort());
      var out = [];
      fields.forEach(function (field) {
        if (isSkip(scope, field)) return;
        var bv = b[field], av = a[field];
        if (isBlob(bv) || isBlob(av)) return;
        if (action === 'create') { if (isEmptyVal(av)) return; }
        else if (action === 'delete') { if (isEmptyVal(bv)) return; }
        else if (sameVal(bv, av)) return;
        var cb = capVal(bv), ca = capVal(av);
        if (cb.skip || ca.skip) return;
        var bvOut = (action === 'create') ? '' : cb.v;
        var avOut = (action === 'delete') ? '' : ca.v;
        var d = { field: field, label: H.labelOf(scope, field), before: bvOut, after: avOut };
        if (cb.t || ca.t) d.truncated = true;
        out.push(d);
      });
      return out;
    };
    H.entryPath = function (scope, recordId) {
      return H.PATH + '/' + scope + '/' + recordId;
    };
    H.currentRecord = function (scope, recordId) {
      var root = C.data || {}, m = H.SCOPES[scope];
      if (!m) return null;
      if (scope === 'monthly') return (((root.together_meta || {}).monthly_fellowship || {})[recordId]) || null;
      if (scope === 'fellowship') return (root.together_fellowship || {})[recordId] || null;
      if (scope === 'event') return (root.together_events || {})[recordId] || null;
      if (scope === 'member') return (root.together_members || {})[recordId] || null;
      if (scope === 'accounting') return (root.together_accounting || {})[recordId] || null;
      return null;
    };
    H.buildEntry = function (scope, action, title, diffs, opts) {
      opts = opts || {};
      var me = (C.auth && C.auth.me) ? C.auth.me() : null;
      return {
        action: action, by: opts.by || (me && (me.name || me.id)) || '사용자',
        byKey: opts.byKey != null ? opts.byKey : ((me && me.key) || ''),
        at: opts.at || Date.now(), title: String(title == null ? '' : title), diffs: diffs || []
      };
    };
    H.log = async function (scope, recordId, action, title, before, after, opts) {
      try {
        if (!H.SCOPES[scope] || !recordId) return false;
        if (['create', 'update', 'delete', 'revert'].indexOf(action) < 0) return false;
        var diffs = H.computeDiffs(scope, action, before, after);
        if (!diffs.length && action === 'update') return false;
        var entry = H.buildEntry(scope, action, title, diffs, opts);
        var path = H.entryPath(scope, recordId);
        /* C.api 직접 사용 — 이력 저장 실패가 본 저장 토스트·배너를 가리지 않게 한다 */
        await C.api(path, 'POST', entry);
        /* 최근 50건만 유지 — 이 <scope>/<recordId> 슬롯의 오래된 항목만 평탄 multi-path PATCH 로 삭제 */
        var all = await C.api(path, 'GET');
        if (all && typeof all === 'object') {
          var keys = Object.keys(all);
          if (keys.length > H.MAX) {
            keys.sort(function (a, b) {
              var ta = Number((all[a] && all[a].at) || 0), tb = Number((all[b] && all[b].at) || 0);
              return (ta - tb) || (a < b ? -1 : (a > b ? 1 : 0));
            });
            var cut = keys.slice(0, keys.length - H.MAX), flat = {};
            cut.forEach(function (k) { flat[k] = null; });
            if (Object.keys(flat).length) await C.api(path, 'PATCH', flat);
          }
        }
        return true;
      } catch (e) {
        /* 이력 저장 실패가 본 저장을 막지 않는다 */
        return false;
      }
    };
    return H;
  })();

  /* ---------------- 1225-98: 하루 1회 자동 백업 · 최근 30일 자동 유지 · 복원 ----------------
     · 저장 위치: together_edit_backups/_daily/<YYYY-MM-DD> = { date, createdAt, by, appVersion, sizeBytes, includedKeys, counts, data }
       목록용 색인: together_edit_backups/_daily_index/<YYYY-MM-DD> (data만 뺀 같은 메타 — 목록은 이것만 읽는다)
     · 기존 레코드별 1칸 백업(together_edit_backups/<scope>/<id>)과 _daily 키로 완전히 분리 — 기존 백업 값은 절대 건드리지 않는다.
     · 대상은 핵심 텍스트 데이터 11개 경로. together_users(로그인 해시·솔트)는 제외하고,
       교제록 단체사진 같은 data:image 바이너리는 빼고 저장한다. 함께 쓰는 백업 경로 자기 자신도 넣지 않는다.
     · 오너·관리자·임원(권한자)이 앱을 열 때 오늘 날짜 칸이 없으면 1회 조용히 생성, today-30d 보다 오래된 날짜 칸은 자동 삭제.
     · 저장은 평탄한 multi-path PATCH(예: { '_daily/2026-12-31': 조각, '_daily_index/2026-12-31': 메타 })만 쓴다.
     · together_cache(C.PATHS)에는 넣지 않고 C.api 로 직접 읽고 쓴다. 실패는 조용히 무시(앱 사용 방해 0). */
  C.autoBackup = (function () {
    var B = {};
    B.PARENT = 'together_edit_backups';
    B.PATH = 'together_edit_backups/_daily';
    B.INDEX_PATH = 'together_edit_backups/_daily_index';
    B.KEEP_DAYS = 30;
    B.RETRY_GAP_MS = 60000;
    B.INCLUDE = [
      'together_members', 'together_events', 'together_fellowship', 'together_attendance', 'together_accounting',
      'together_mission_config', 'together_mission_mcheyne', 'together_mission_prayer', 'together_mission_thanks',
      'together_mission_piece', 'together_meta'
    ];
    B.EXCLUDE = ['together_users', 'together_edit_backups', 'together_edit_locks', 'together_change_log'];
    B._doneDate = null;
    B._running = null;
    B._lastTryDate = null;
    B._lastTryAt = 0;
    B._index = null;
    B.lastResult = null;

    function isBlob(v) { return typeof v === 'string' && /^data:(image|application|audio|video|font)\//i.test(v); }
    function utf8Len(str) {
      try { if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(str).length; } catch (e) {}
      try { return unescape(encodeURIComponent(str)).length; } catch (e2) { return str.length; }
    }
    /* 무거운 바이너리(data:… URL) 제거 — 사진 배열처럼 전부 바이너리면 키째 뺀다 */
    B.stripHeavy = function (v) {
      if (isBlob(v)) return undefined;
      if (Array.isArray(v)) {
        var out = [], dropped = 0;
        for (var i = 0; i < v.length; i++) {
          var c = B.stripHeavy(v[i]);
          if (c === undefined) dropped++; else out.push(c);
        }
        if (v.length > 0 && dropped === v.length) return undefined;
        return out;
      }
      if (v && typeof v === 'object') {
        var o = {};
        for (var k in v) {
          if (!Object.prototype.hasOwnProperty.call(v, k)) continue;
          var cv = B.stripHeavy(v[k]);
          if (cv !== undefined) o[k] = cv;
        }
        return o;
      }
      return v;
    };
    B.isDateKey = function (s) { return C.isYmd(s); };
    B.cutoff = function (today) { return C.addDays(today, -B.KEEP_DAYS); };
    B.isStale = function (dateKey, today) { return B.isDateKey(dateKey) && dateKey < B.cutoff(today); };
    B.staleList = function (index, today) {
      return Object.keys(index || {}).filter(function (d) { return B.isStale(d, today); });
    };
    function countOf(key, v) {
      if (v == null) return 0;
      if (typeof v !== 'object') return 1;
      var keys = Object.keys(v);
      if (key === 'together_mission_mcheyne' || key === 'together_mission_prayer') {
        var n = 0;
        keys.forEach(function (uk) {
          var u = v[uk]; if (u && typeof u === 'object') n += Object.keys(u).filter(function (d) { return C.isYmd(d); }).length;
        });
        return n;
      }
      return keys.length;
    }
    B.build = function (date, opts) {
      opts = opts || {};
      date = B.isDateKey(date) ? date : C.today();
      var me = (C.auth && C.auth.me) ? C.auth.me() : null;
      var data = {}, includedKeys = [], counts = {};
      B.INCLUDE.forEach(function (k) {
        var src = (C.data && C.data[k] != null) ? C.data[k] : null;
        var cleaned = src == null ? null : B.stripHeavy(C.clone(src));
        if (cleaned === undefined) cleaned = null;
        data[k] = cleaned; includedKeys.push(k); counts[k] = countOf(k, cleaned);
      });
      var json = '';
      try { json = JSON.stringify(data); } catch (e) { json = ''; }
      return {
        date: date, createdAt: opts.createdAt || Date.now(),
        by: opts.by != null ? opts.by : (me ? (me.name || me.id || '') : ''),
        appVersion: C.VERSION, sizeBytes: utf8Len(json),
        includedKeys: includedKeys, counts: counts, data: data
      };
    };
    B.meta = function (snap) {
      return {
        date: snap.date, createdAt: snap.createdAt, by: snap.by, appVersion: snap.appVersion,
        sizeBytes: snap.sizeBytes, includedKeys: (snap.includedKeys || []).slice(), counts: snap.counts || {}
      };
    };
    function cleanupFlat(stale) {
      var flat = {};
      (stale || []).forEach(function (d) { flat['_daily/' + d] = null; flat['_daily_index/' + d] = null; });
      return flat;
    }
    B.loadIndex = async function (force) {
      if (!force && B._index) return B._index;
      var v = await C.api(B.INDEX_PATH, 'GET');
      var out = (v && typeof v === 'object') ? v : {};
      B._index = out;
      return out;
    };
    B.save = async function (snap, stale) {
      var flat = cleanupFlat(stale);
      flat['_daily/' + snap.date] = snap;
      flat['_daily_index/' + snap.date] = B.meta(snap);
      await C.api(B.PARENT, 'PATCH', flat);
      return true;
    };
    B.deleteStale = async function (stale) {
      if (!stale || !stale.length) return 0;
      await C.api(B.PARENT, 'PATCH', cleanupFlat(stale));
      return stale.length;
    };
    function nextIndex(idx, snap, stale) {
      var nidx = {};
      for (var k in (idx || {})) { if (!Object.prototype.hasOwnProperty.call(idx, k)) continue; if ((stale || []).indexOf(k) < 0) nidx[k] = idx[k]; }
      if (snap) nidx[snap.date] = B.meta(snap);
      return nidx;
    }
    B.notifyChanged = function () {
      try { if (C.admin && C.admin.onAutoBackupChanged) C.admin.onAutoBackupChanged(); } catch (e) {}
    };
    /* 하루 1회 자동 백업 — 권한자가 앱을 열 때 호출. 절대 throw 하지 않는다. */
    B.dailyCheck = function () {
      try {
        if (!(C.auth && C.auth.isOfficer && C.auth.isOfficer())) return Promise.resolve({ ok: true, skipped: 'role' });
      } catch (e) { return Promise.resolve({ ok: true, skipped: 'role' }); }
      var today = C.today();
      if (!B.isDateKey(today)) return Promise.resolve({ ok: true, skipped: 'date' });
      if (B._doneDate === today) return Promise.resolve({ ok: true, skipped: 'done', date: today });
      if (B._running) return B._running;
      var now = Date.now();
      if (B._lastTryDate === today && B._lastTryAt && (now - B._lastTryAt) < B.RETRY_GAP_MS) return Promise.resolve({ ok: true, skipped: 'throttle', date: today });
      B._lastTryDate = today; B._lastTryAt = now;
      var pr = (async function () {
        try {
          var idx = await B.loadIndex(true);
          var stale = B.staleList(idx, today);
          if (idx[today]) {
            if (stale.length) { await B.deleteStale(stale); B._index = nextIndex(idx, null, stale); B.notifyChanged(); }
            B._doneDate = today;
            return { ok: true, skipped: 'exists', date: today, cleaned: stale.length };
          }
          var snap = B.build(today);
          await B.save(snap, stale);
          B._index = nextIndex(idx, snap, stale);
          B._doneDate = today;
          B.notifyChanged();
          return { ok: true, created: true, date: today, cleaned: stale.length, sizeBytes: snap.sizeBytes };
        } catch (e) {
          return { ok: false, date: today, error: (e && e.message) || String(e) };
        }
      })();
      B._running = pr;
      pr.then(function (res) { if (B._running === pr) B._running = null; B.lastResult = res; return res; });
      return pr;
    };
    /* 수동 「지금 백업」 — 오늘 날짜 칸을 지금 데이터로 새로 쓰고 30일 초과분을 정리한다 */
    B.runNow = async function () {
      try {
        if (!(C.auth && C.auth.isOfficer && C.auth.isOfficer())) return { ok: false, error: '권한 없음' };
        var today = C.today();
        if (!B.isDateKey(today)) return { ok: false, error: '날짜 오류' };
        var idx = await B.loadIndex(true);
        var stale = B.staleList(idx, today);
        var snap = B.build(today);
        await B.save(snap, stale);
        B._index = nextIndex(idx, snap, stale);
        B._doneDate = today; B._lastTryDate = today; B._lastTryAt = Date.now();
        B.notifyChanged();
        return { ok: true, created: true, date: today, cleaned: stale.length, sizeBytes: snap.sizeBytes, meta: B.meta(snap) };
      } catch (e) {
        return { ok: false, error: (e && e.message) || String(e) };
      }
    };
    B.fetchSnapshot = async function (date) {
      if (!B.isDateKey(date)) throw new Error('잘못된 날짜입니다.');
      var v = await C.api(B.PATH + '/' + date, 'GET');
      if (!v || typeof v !== 'object' || !v.data || typeof v.data !== 'object') throw new Error('백업 데이터를 찾을 수 없습니다.');
      return v;
    };
    /* 복원 — 스냅샷에 담긴 together_* 11개 경로만 덮어쓴다(회원 계정·백업 경로는 절대 건드리지 않음).
       사진을 뺀 백업이므로, 지금 기록에 남아 있는 교제록 단체사진은 그 레코드가 살아 있으면 유지한다. */
    B.restoreSnapshot = async function (snap) {
      if (!snap || !snap.data || typeof snap.data !== 'object') throw new Error('백업 데이터를 찾을 수 없습니다.');
      var data = snap.data;
      var keys = B.INCLUDE.filter(function (k) { return Object.prototype.hasOwnProperty.call(data, k); });
      if (!keys.length) throw new Error('복원할 데이터가 없습니다.');
      for (var i = 0; i < keys.length; i++) {
        var k = keys[i];
        var val = data[k] == null ? null : C.clone(data[k]);
        if (k === 'together_fellowship' && val && typeof val === 'object') {
          var cur = (C.data && C.data.together_fellowship) || {};
          Object.keys(val).forEach(function (id) {
            var rec = val[id], old = cur[id];
            if (rec && typeof rec === 'object' && !rec.photos && old && Array.isArray(old.photos) && old.photos.length) rec.photos = C.clone(old.photos);
          });
        }
        await C.db.set(k, val);
      }
      await C.db.load();
      return { ok: true, date: snap.date || '', keys: keys };
    };
    B.restore = async function (date) {
      var snap = await B.fetchSnapshot(date);
      return B.restoreSnapshot(snap);
    };
    return B;
  })();

  /* ---------------- 큰 탭 안 좌우 스와이프 → 세부 탭 이동 ---------------- */
  C.SUBTAB_ORDER = function (tab) {
    if (tab === 'mission') return (C.missions && C.missions.canOpenConfig && C.missions.canOpenConfig()) ? ['mine', 'all', 'config'] : ['mine', 'all'];
    if (tab === 'fellowship') return ['events', 'dept', 'officer', 'visit', 'monthly'];
    if (tab === 'meeting') return ['check', 'stats'];
    if (tab === 'admin') return (C.auth && C.auth.isAdmin && C.auth.isAdmin()) ? ['me', 'users', 'history', 'backup', 'rules'] : ['me', 'users', 'backup'];
    if (tab === 'accounting') return ['ledger', 'dues'];
    return [];
  };
  C.currentSubtab = function (tab) {
    tab = tab || C.ui.tab;
    if (tab === 'mission') return C.ui.mView || 'mine';
    if (tab === 'fellowship') return C.ui.fellowshipType || 'events';
    if (tab === 'meeting') return C.ui.aView || 'check';
    if (tab === 'admin') return C.ui.adView || 'me';
    if (tab === 'accounting') return C.ui.accView === 'dues' ? 'dues' : 'ledger';
    return '';
  };
  C.swipeSubtab = function (dir) {
    var tab = C.ui.tab, order = C.SUBTAB_ORDER(tab);
    if (order.length < 2) return false;
    var cur = C.currentSubtab(tab), i = order.indexOf(cur); if (i < 0) i = 0;
    var ni = i + (dir > 0 ? 1 : -1);
    if (ni < 0 || ni >= order.length) return false;
    var next = order[ni];
    if (tab === 'mission' && C.missions) C.missions.setView(next);
    else if (tab === 'fellowship' && C.fellowship) C.fellowship.setType(next);
    else if (tab === 'meeting' && C.attendance) C.attendance.setView(next);
    else if (tab === 'admin' && C.admin) C.admin.setView(next);
    else if (tab === 'accounting' && C.accounting && C.accounting.setView) C.accounting.setView(next);
    /* 서브탭 스와이프: 방향 슬라이드·끌림 없이 즉시 전환 */
    if (C.app && C.app.animateView) { try { C.app.animateView(); } catch (e) {} }
    return true;
  };
  (function () {
    var sx = 0, sy = 0, st = 0, armed = false;
    function blocked(target) {
      try {
        if (document.body && (document.body.classList.contains('modal-open') || document.body.classList.contains('sheet-open'))) return true;
        if (document.querySelector && (document.querySelector('.modal-bg') || document.querySelector('.sheet-bg'))) return true;
        var el = target && target.closest ? target : null;
        if (!el) return false;
        if (el.closest('input, textarea, select, [contenteditable="true"], .seg, .table-wrap, .acc-ledger, .barchart, .calendar, .people-box, .chip-row, .ev-cal')) return true;
      } catch (e) {}
      return false;
    }
    try {
      document.addEventListener('touchstart', function (ev) {
        try {
          var t = ev.touches && ev.touches[0]; if (!t) return;
          sx = t.clientX; sy = t.clientY; st = Date.now(); armed = !blocked(ev.target);
        } catch (e) {}
      }, { passive: true });
      document.addEventListener('touchend', function (ev) {
        try {
          if (!armed) return; armed = false;
          var t = (ev.changedTouches && ev.changedTouches[0]) || (ev.touches && ev.touches[0]); if (!t) return;
          var dx = t.clientX - sx, dy = t.clientY - sy, dt = Date.now() - st;
          if (dt > 500) return;
          if (Math.abs(dx) <= 56) return;
          if (Math.abs(dx) <= Math.abs(dy) * 1.6) return;
          C.swipeSubtab(dx < 0 ? 1 : -1);
        } catch (e) {}
      }, { passive: true });
    } catch (e) {}
  })();

  /* 전역 위임: 버튼을 눌렀다 뗀 탭이 확정될 때만 가벼운 tap 햅틱(1225-42)
     pointerdown 즉시 울리면 버튼 위에서 스크롤을 시작해도 진동이 울려서, 누른 위치를 기록해 두고
     pointerup에서 이동 거리가 작을 때만 울린다. 스크롤·스와이프·드래그로 이어지면
     pointermove 거리 초과 또는 pointercancel로 취소되어 진동이 없다.
     한 터치당 중복 진동 방지(1223-13): 150ms dedup · 보조 포인터(ev.isPrimary===false) 무시 ·
     이후 click 핸들러 햅틱은 _lastTouchHapticAt 700ms 가드 · 손잡이 드래그(.drag-handle)·[data-no-haptic] 제외 */
  C._tapHapticAt = 0;
  C._tapHapticDown = null;
  C._onTapHapticDown = function (ev) {
    try {
      C._tapHapticDown = null;
      if (!ev) return;
      if (ev.isPrimary === false) return;
      if (ev.button !== undefined && ev.button > 0) return;
      var t = ev.target;
      var el = t && t.closest ? t.closest('button, [role=button], .bnav-btn, .seg-btn, .chip-btn, .summary-card') : null;
      if (!el || el.disabled) return;
      if (el.closest && el.closest('.drag-handle, [data-no-haptic]')) return;
      C._tapHapticDown = { el: el, x: ev.clientX || 0, y: ev.clientY || 0, at: Date.now(), id: ev.pointerId };
    } catch (e) {}
  };
  C._onTapHapticMove = function (ev) {
    try {
      var d = C._tapHapticDown;
      if (!d || !ev) return;
      if (ev.pointerId !== undefined && d.id !== undefined && ev.pointerId !== d.id) return;
      if (Math.abs((ev.clientX || 0) - d.x) > 10 || Math.abs((ev.clientY || 0) - d.y) > 10) C._tapHapticDown = null;
    } catch (e) {}
  };
  C._onTapHapticUp = function (ev) {
    try {
      var d = C._tapHapticDown;
      C._tapHapticDown = null;
      if (!d || !ev) return;
      if (ev.isPrimary === false) return;
      if (ev.pointerId !== undefined && d.id !== undefined && ev.pointerId !== d.id) return;
      if (Math.abs((ev.clientX || 0) - d.x) > 10 || Math.abs((ev.clientY || 0) - d.y) > 10) return;
      var t = ev.target;
      var el = t && t.closest ? t.closest('button, [role=button], .bnav-btn, .seg-btn, .chip-btn, .summary-card') : null;
      if (!el || el !== d.el || el.disabled) return;
      var now = Date.now();
      if (C._tapHapticAt && now - C._tapHapticAt < 150) return;
      C._tapHapticAt = now;
      C._touchHaptic('tap');
    } catch (e) {}
  };
  C._onTapHapticCancel = function () { C._tapHapticDown = null; };
  try {
    document.addEventListener('pointerdown', C._onTapHapticDown, { capture: true, passive: true });
    document.addEventListener('pointermove', C._onTapHapticMove, { capture: true, passive: true });
    document.addEventListener('pointerup', C._onTapHapticUp, { capture: true, passive: true });
    document.addEventListener('pointercancel', C._onTapHapticCancel, { capture: true, passive: true });
  } catch (e) {}
})();
