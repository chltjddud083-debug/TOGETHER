/* 교제록 포스터 (1225-48 → 1225-50)
   참고 페이지(youth-fellowship-poster)의 입력 항목·실시간 포스터 미리보기·디자인 4종·색상 6종+직접 선택·
   단체사진(최대 4장)·기도 부탁 행 추가/삭제·PNG 이미지 저장/공유를 TOGETHER 교제록에 그대로 옮긴다.
   1225-49: opt.unifiedDept — 부서 교제록은 포스터 만들기가 메인인 단일 통합 화면.
     · 교제 유형 선택(전체교제/부서별교제) 없음 → 부서별교제 고정 · 제목(카드 표시)·장소·일정 연결을 모임 정보에 통합
     · 참석자 섹션에 부서원 선택 칩(together_members) — 칩 ↔ 형제/자매 명단 양방향 실시간 연동(중복 제거)
     · 하단 고정 액션 바: 포스터 이미지로 저장(PNG) + 💾 저장(권한자만)
   1225-50: 부서 교제록은 「부서 이름」 입력칸 하나로 통일(기본값 동행부 · 포스터 큰 제목과 저장 deptName/org 에 함께 연동).
     · 카드 펼침에는 완성된 포스터 미리보기만 표시(staticPvHtml · 사진·설명 텍스트 없이 포스터 DOM 재사용).
   · 겉모습은 TOGETHER 기존 스타일(흰 카드 · #e2e8f0 테두리 · 왼쪽 4px 파랑 띠 · 연회색 트랙 세그먼트 탭,
     흰 알약 · 파란 글씨 · .btn/.input)을 따르고, 포스터 본체는 참고 페이지 디자인 4종을 그대로 쓴다.
   · 뒤로가기(popstate)면 포스터만 닫힌다 — TG.pushLayer('fposter') 로 히스토리 스택에 올린다.
   · 단체사진(base64)은 Firebase에 저장하지 않는다 — 기기 메모리에서만 쓰고 포스터 PNG에만 들어간다.
   · html2canvas@1.4.1 은 '포스터 이미지로 저장'을 누를 때만 CDN에서 동적으로 불러온다(첫 로딩 영향 0).
   사용:
     window.TGPoster.open({ entry, id, roster, defaultOrg, canSave, saveLabel, onSave, onSaved, onClose,
                            unifiedDept, title, memberPool, memberGenders, eventLinkHtml, linkedEventId })
       entry     : 포스터에 채울 값 { org, title, place, date, type(전체교제|부서별교제), deptName, speaker, topic,
                                      design, theme, names, names2, cap, content, pray }
       roster    : 기도 부탁 이름 자동완성(datalist)에 넣을 이름 배열
       unifiedDept : true 면 부서 교제록 통합 화면(부서별교제 고정·부서원 칩·하단 고정 저장 바)
       memberPool  : 통합 화면 부서원 칩 이름 배열 / memberGenders: { 이름: 'b'|'s' }
       eventLinkHtml : 통합 화면 일정 연결 칸 HTML(fellowship.js 가 만든다) / linkedEventId: 이미 연결된 일정 id
       onSave    : function(fields) -> Promise — 교제록 DB 저장은 fellowship.js 가 한다 */
(function () {
  if (!window.TG) return;
  var C = window.TG;

  var DESIGNS = [['clipboard', '클립보드'], ['minimal', '미니멀'], ['pastel', '파스텔'], ['dark', '모던다크']];
  /* 포스터 색상 프리셋 6종 — 참고 페이지와 같은 [이름, --y, --yb, --am] 세트 */
  var THEMES = [
    ['노랑', '#FBE88F', '#E4CF6E', '#E8B63A'],
    ['하늘', '#C4E2F7', '#92C6EA', '#3C94D6'],
    ['연두', '#D3EDB9', '#A9D684', '#5FAE3A'],
    ['분홍', '#FACFDD', '#EEA6BE', '#E0628C'],
    ['보라', '#DFD3F6', '#BFAAE9', '#8A62D6'],
    ['주황', '#FDDDB8', '#F2BA81', '#EE8A2A']
  ];
  var DEF_THEME = '#E8B63A';
  /* 1225-50: 단체사진 강한 압축 후 Firebase(photos 배열)에 함께 저장 — 긴 변 800px · JPEG 0.65 · 1장 ~120KB 이하 · 4장 합계 ~480KB 안전 상한 */
  var PHOTO = { maxSide: 800, quality: 0.65, oneMax: 160000, totalMax: 640000, fallbackSide: 640, fallbackQ: 0.45 };
  var H2C_URL = 'https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js';
  var h2cP = null;
  var DOW = ['일', '월', '화', '수', '목', '금', '토'];

  function p2(n) { return (n < 10 ? '0' : '') + n; }
  function trim(v) { return String(v == null ? '' : v).trim(); }
  function hex6(v) { return /^#[0-9a-fA-F]{6}$/.test(String(v || '')) ? String(v) : ''; }
  function low(v) { return String(v || '').toLowerCase(); }
  function toHex(c) { var s = (+c).toString(16); return s.length < 2 ? '0' + s : s; }
  /* 직접 고른 색 c 로 --y(흰색 65% 섞기)·--yb(35%)·--am(원색) 세트를 만든다 */
  function mix(h, t) {
    var n = parseInt(String(h || DEF_THEME).replace('#', ''), 16);
    if (isNaN(n)) return h;
    return '#' + toHex(Math.round(((n >> 16) & 255) + (255 - ((n >> 16) & 255)) * t)) +
      toHex(Math.round(((n >> 8) & 255) + (255 - ((n >> 8) & 255)) * t)) +
      toHex(Math.round((n & 255) + (255 - (n & 255)) * t));
  }
  /* 이름은 쉼표·줄바꿈·띄어쓰기로 구분하고 중복은 뺀다 */
  function splitNames(v) {
    var out = [], seen = {};
    String(v == null ? '' : v).split(/[\s,，、;]+/).forEach(function (s) {
      s = s.trim(); if (!s || seen[s]) return; seen[s] = 1; out.push(s);
    });
    return out;
  }
  /* 직접 고른 색이 프리셋이면 그 세트, 아니면 흰색을 섞어 --y/--yb/--am 세트를 만든다 */
  function themeVars(am) {
    var hit = null;
    THEMES.forEach(function (t) { if (low(t[3]) === low(am)) hit = t; });
    return hit ? { y: hit[1], yb: hit[2], am: hit[3] } : { y: mix(am, 0.65), yb: mix(am, 0.35), am: am };
  }
  function validDate(s) {
    var v = String(s || '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return '';
    var y = +v.slice(0, 4), m = +v.slice(5, 7), d = +v.slice(8, 10), dt = new Date(y, m - 1, d);
    return (dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d) ? v : '';
  }
  function today() { var t = new Date(); return t.getFullYear() + '-' + p2(t.getMonth() + 1) + '-' + p2(t.getDate()); }

  function el(tag, cls, text, id) {
    var d = document.createElement(tag);
    if (cls) d.className = cls;
    if (text != null && text !== '') d.textContent = text;
    if (id) d.id = id;
    return d;
  }

  /* html2canvas 1.4.1 — '포스터 이미지로 저장'을 처음 누를 때만 CDN에서 불러온다 */
  function loadH2C() {
    if (window.html2canvas) return Promise.resolve(window.html2canvas);
    if (!h2cP) {
      h2cP = new Promise(function (res, rej) {
        var s = document.createElement('script');
        s.src = H2C_URL; s.async = true;
        s.onload = function () { if (window.html2canvas) res(window.html2canvas); else { h2cP = null; rej(new Error('load')); } };
        s.onerror = function () { h2cP = null; rej(new Error('load')); };
        document.head.appendChild(s);
      });
    }
    return h2cP;
  }

  function downloadBlob(blob, fname) {
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = fname;
    document.body.appendChild(a); a.click();
    setTimeout(function () { try { URL.revokeObjectURL(a.href); } catch (x) {} if (a.parentNode) a.parentNode.removeChild(a); }, 4000);
  }

  /* 포스터 DOM(미리보기·카드 정적 포스터 공통)을 PNG 로 내보낸다 — html2canvas 는 처음 필요할 때만 CDN 에서 불러온다 */
  function exportPng(pv, fname) {
    return loadH2C().then(function (h2c) {
      var scale = Math.max(2, 1080 / (pv.clientWidth || 360));
      return h2c(pv, { scale: scale, backgroundColor: null, useCORS: true });
    }).then(function (canvas) {
      return new Promise(function (res) { canvas.toBlob(res, 'image/png'); });
    }).then(function (blob) {
      if (!blob) throw new Error('empty');
      var file = null;
      try { file = new File([blob], fname, { type: 'image/png' }); } catch (x) {}
      if (file && navigator.canShare && navigator.canShare({ files: [file] })) {
        return navigator.share({ files: [file] }).then(function () {
          return '공유 창에서 ‘이미지 저장’을 누르면 사진첩에 저장돼요.';
        }, function (err) {
          if (err && err.name === 'AbortError') return '';
          downloadBlob(blob, fname);
          return '저장했어요.';
        });
      }
      downloadBlob(blob, fname);
      return '저장했어요.';
    });
  }
  /* 1225-50: 저장된 교제록 값으로 완성된 포스터 DOM 을 만든다(카드 펼침 전용 · 모달의 id 와 겹치지 않게 id 없이) */
  function staticPv(entry) {
    entry = entry || {};
    var design = 'clipboard';
    DESIGNS.forEach(function (d) { if (d[0] === entry.design) design = d[0]; });
    var am = hex6(entry.theme) || DEF_THEME;
    var tv = themeVars(am);
    var pv = el('div', 'fp-pv fp-pv-static');
    pv.setAttribute('data-design', design);
    pv.setAttribute('data-static', '1');
    pv.setAttribute('role', 'img');
    pv.setAttribute('aria-label', '교제록 포스터');
    pv.style.setProperty('--y', tv.y); pv.style.setProperty('--yb', tv.yb); pv.style.setProperty('--am', tv.am);
    function mkCard() {
      var cd = el('div', 'fp-cd'); var inn = el('div', 'fp-in'); cd.appendChild(inn); pv.appendChild(cd); return inn;
    }
    /* 1) 날짜·부서(큰 제목)·교제록·유형·참석자 */
    var inn1 = mkCard();
    var pill = el('span', 'fp-pill');
    var dv = validDate(entry.date);
    if (dv) {
      var y = +dv.slice(0, 4), m = +dv.slice(5, 7), d = +dv.slice(8, 10);
      pill.textContent = p2(y % 100) + '.' + p2(m) + '.' + p2(d) + ' (' + DOW[new Date(y, m - 1, d).getDay()] + ')';
    } else pill.textContent = '--.--.--';
    inn1.appendChild(pill);
    var org = trim(entry.org) || trim(entry.deptName) || '동행부';
    var deptVal = trim(entry.deptName) || org;
    inn1.appendChild(el('div', 'fp-t1', org));
    inn1.appendChild(el('div', 'fp-t2', '교제록'));
    inn1.appendChild(el('div', 'fp-kind', deptVal + ' 부서별교제'));
    var seen = {}, a = [], b = [];
    splitNames(entry.names || '').forEach(function (n) { if (!seen[n]) { seen[n] = 1; a.push(n); } });
    splitNames(entry.names2 || '').forEach(function (n) { if (!seen[n]) { seen[n] = 1; b.push(n); } });
    var n = a.length + b.length;
    if (n) {
      var att = el('div', 'fp-att');
      att.appendChild(el('span', 'fp-dk', '함께해 주신 형제자매님들'));
      if (a.length) att.appendChild(el('p', 'fp-nm', '형제 : ' + a.join(', ')));
      if (b.length) att.appendChild(el('p', 'fp-nm', '자매 : ' + b.join(', ')));
      att.appendChild(el('p', 'fp-nm fp-pn', '총 ' + n + '명'));
      inn1.appendChild(att);
    }
    /* 2) 오늘의 말씀 */
    var tp = trim(entry.topic), sp = trim(entry.speaker);
    if (tp || sp) {
      var innW = mkCard(); innW.appendChild(el('span', 'fp-pill', '오늘의 말씀'));
      if (tp) innW.appendChild(el('h4', 'fp-topic', tp));
      if (sp) innW.appendChild(el('p', 'fp-spk', '강사 ' + sp));
    }
    /* 3) 단체사진 — 저장된 photos(data URL 배열)가 있으면 카드 포스터에도 그대로 보여 준다(1225-50) */
    var ph = Array.isArray(entry.photos) ? entry.photos.filter(function (u) { return typeof u === 'string' && u; }).slice(0, 4) : [];
    if (ph.length) {
      var innP = mkCard(); innP.appendChild(el('span', 'fp-pill', '단체사진'));
      var pics = el('div', 'fp-pics');
      ph.forEach(function (u) {
        var d = el('div', 'fp-ph'); var im = document.createElement('img'); im.src = u; im.alt = '단체사진';
        d.appendChild(im); pics.appendChild(d);
      });
      innP.appendChild(pics);
      var cp = trim(entry.cap);
      if (cp) innP.appendChild(el('p', 'fp-cap', cp));
    }
    /* 4) 교제 내용 */
    var ct = trim(entry.content);
    if (ct) { var innC = mkCard(); innC.appendChild(el('span', 'fp-pill', '교제 내용')); innC.appendChild(el('p', 'fp-bd', ct)); }
    /* 5) 기도 부탁 */
    var items = (Array.isArray(entry.pray) ? entry.pray : []).filter(function (p) { return Array.isArray(p) && (trim(p[0]) || trim(p[1])); });
    if (items.length) {
      var innR = mkCard(); innR.appendChild(el('span', 'fp-pill', '기도 부탁'));
      var ul = el('ul', 'fp-pray');
      items.forEach(function (it) {
        var li = document.createElement('li');
        var nm = trim(it[0]), q = trim(it[1]);
        if (nm) { var bb = document.createElement('b'); bb.textContent = nm; li.appendChild(bb); }
        li.appendChild(document.createTextNode((nm && q ? ' — ' : '') + q));
        ul.appendChild(li);
      });
      innR.appendChild(ul);
    }
    return pv;
  }
  function staticPvHtml(entry) { return staticPv(entry).outerHTML; }
  /* .fp-pv-static 글자 크기를 카드 폭에 맞춘다(본문 포스터와 같은 clientWidth/28 규칙) */
  function fitOne(pv) { var w = pv && pv.clientWidth; if (w) pv.style.fontSize = (w / 28) + 'px'; }
  function fitStatic(root) {
    var scope = root || document;
    if (scope && scope.classList && scope.classList.contains('fp-pv-static')) fitOne(scope);
    var list = scope && scope.querySelectorAll ? scope.querySelectorAll('.fp-pv-static') : [];
    Array.prototype.forEach.call(list, function (pv) {
      if (pv.closest && pv.closest('[hidden]')) return;
      fitOne(pv);
    });
  }
  function saveImage(pv, fname) { return exportPng(pv, fname); }
  /* 1225-50: 사진을 정해진 긴 변·품질로 다시 압축(JPEG). 이미지가 아니거나 실패하면 원본을 돌려준다. */
  function shrinkDataUrl(u, maxSide, q) {
    return new Promise(function (res) {
      try {
        var im = new Image();
        im.onload = function () {
          try {
            var r = Math.min(1, maxSide / Math.max(im.width, im.height, 1));
            var c = document.createElement('canvas');
            c.width = Math.max(1, Math.round(im.width * r)); c.height = Math.max(1, Math.round(im.height * r));
            c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
            res(c.toDataURL('image/jpeg', q));
          } catch (x) { res(u); }
        };
        im.onerror = function () { res(u); };
        im.src = u;
      } catch (x) { res(u); }
    });
  }
  /* 용량 안전망: 4장 합계가 너무 크면(약 480KB 초과) 640px·품질 0.45 로 한 번 더 압축해 Firebase 저장 실패를 막는다 */
  function fitPhotosTotal(arr) {
    arr = Array.isArray(arr) ? arr.filter(function (u) { return typeof u === 'string' && u; }) : [];
    var total = arr.reduce(function (s, u) { return s + u.length; }, 0);
    if (total <= PHOTO.totalMax) return Promise.resolve(arr);
    return Promise.all(arr.map(function (u) { return shrinkDataUrl(u, PHOTO.fallbackSide, PHOTO.fallbackQ); }));
  }

  function open(opt) {
    opt = opt || {};
    /* 1225-53: 교제록 포스터는 부서교제록(dept) 통합 화면 전용 — 임원교제·심방교제에서는 포스터 편집/미리보기를 열지 않는다 */
    if (!opt.unifiedDept) {
      if (window.TG && window.TG.toast) window.TG.toast('포스터는 부서교제록에서만 만들 수 있습니다.', 'info');
      return;
    }
    var e0 = opt.entry || {};
    var isNew = !opt.id;
    var unified = !!opt.unifiedDept;   /* 1225-49: 부서 교제록 통합 화면 — 부서별교제 고정 */
    /* 1225-50: 저장된 단체사진(photos 배열)이 있으면 불러와 보여 주고, 수정·삭제 후 다시 저장하면 반영된다(옛 기록에 photos 없어도 빈 배열) */
    var photos = Array.isArray(e0.photos) ? e0.photos.filter(function (u) { return typeof u === 'string' && u; }).slice(0, 4) : [];
    var state = {
      type: unified ? '부서별교제' : (e0.type === '부서별교제' ? '부서별교제' : '전체교제'),
      design: 'clipboard',
      theme: hex6(e0.theme) || DEF_THEME
    };
    DESIGNS.forEach(function (d) { if (d[0] === e0.design) state.design = d[0]; });

    var initPray = [];
    if (Array.isArray(e0.pray)) {
      e0.pray.forEach(function (p) {
        if (Array.isArray(p) && (trim(p[0]) || trim(p[1]))) initPray.push([String(p[0] == null ? '' : p[0]), String(p[1] == null ? '' : p[1])]);
      });
    }
    if (!initPray.length) initPray.push(['', '']);

    /* ---------- 모달 뼈대 (TG.pushLayer: 뒤로가기면 이 팝업만 닫힌다) ---------- */
    var ov = el('div', 'fp-ov');
    var panel = el('div', 'fp-panel' + (isNew ? ' is-new' : ' is-edit'));
    ov.appendChild(panel);

    var hd = el('div', 'fp-hd');
    hd.appendChild(el('div', 'fp-hd-title', opt.title || '🖼 교제록 포스터'));
    var closeB = el('button', 'btn small ghost fp-close', '닫기', 'fpClose'); closeB.type = 'button';
    hd.appendChild(closeB);
    panel.appendChild(hd);

    var body = el('div', 'fp-body');
    var formCol = el('div', 'fp-form');
    var pvCol = el('div', 'fp-pvcol');
    body.appendChild(formCol); body.appendChild(pvCol);
    panel.appendChild(body);
    /* 1225-49: 통합 부서 교제록 — 하단 고정 액션 바(포스터 이미지로 저장 + 💾 저장) */
    var foot = null, footActs = null, footMsg = null;
    if (unified) {
      foot = el('div', 'fp-foot'); footActs = el('div', 'fp-foot-acts'); footMsg = el('div', 'fp-foot-msg');
      foot.appendChild(footActs); foot.appendChild(footMsg); panel.appendChild(foot);
    }

    /* 1225-59: 각 칸이 포스터 어디에 반영되는지 배지(fp-map) — fs() 섹션 헤더·lab() 라벨 옆에 붙인다 */
    function fs(title, badge, badgeCls) {
      var box = el('div', 'fp-fs');
      var h = el('div', 'fp-fsh');
      h.appendChild(el('span', 'fp-fst', title));
      if (badge) h.appendChild(el('span', 'fp-map' + (badgeCls ? ' ' + badgeCls : ''), badge));
      box.appendChild(h);
      return { box: box, head: h };
    }
    function lab(text, input, extra, badge, badgeCls) {
      var l = el('label', 'fp-l' + (extra ? ' ' + extra : ''));
      var row = el('span', 'fp-lrow');
      row.appendChild(el('span', 'fp-lt', text));
      if (badge) row.appendChild(el('span', 'fp-map' + (badgeCls ? ' ' + badgeCls : ''), badge));
      l.appendChild(row);
      l.appendChild(input);
      return l;
    }
    function textInput(id, value, ph, extra) {
      var i = el('input', 'input fp-inp' + (extra ? ' ' + extra : ''));
      i.type = 'text'; i.id = id; i.value = value || ''; if (ph) i.placeholder = ph;
      return i;
    }
    function area(id, value, ph, rows) {
      var t = el('textarea', 'input fp-ta'); t.id = id; t.value = value || ''; if (ph) t.placeholder = ph; t.rows = rows || 2;
      return t;
    }
    function segButtons(box, items, cur) {
      items.forEach(function (it) {
        var b = el('button', 'fp-seg-btn', it[1]); b.type = 'button';
        b.setAttribute('data-val', it[0]); b.setAttribute('role', 'radio'); b.setAttribute('aria-checked', it[0] === cur ? 'true' : 'false');
        box.appendChild(b);
      });
      return box;
    }
    function paintSeg(box, picked) {
      Array.prototype.forEach.call(box.children, function (b) {
        var on = b === picked;
        b.setAttribute('aria-checked', on ? 'true' : 'false');
      });
    }

    formCol.appendChild(el('p', 'fp-lead', unified ? '각 칸 옆 배지로 포스터 어디에 반영되는지 확인하세요. 입력하면 포스터가 바로 만들어지고, 저장하면 교제록 카드에 반영돼요.' : '입력하면 포스터가 바로 만들어져요.'));

    /* 1225-59: 입력칸을 「🖼️ 포스터에 바로 반영」과 「📝 교제록에만 저장 (포스터 미반영)」 두 그룹으로 재배치.
       배지는 같은 파일의 render() 가 실제로 그리는 위치 기준 — 포스터에 그리지 않는 칸은 전부 두 번째 그룹에 모은다. */
    var grpPoster = el('div', 'fp-grp fp-grp-poster', undefined, 'fpGrpPoster');
    var gpHead = el('div', 'fp-grph');
    gpHead.appendChild(el('span', 'fp-grpt', '🖼️ 포스터에 바로 반영되는 항목'));
    gpHead.appendChild(el('span', 'fp-grpnote', '적으면 포스터에 그대로 그려져요'));
    grpPoster.appendChild(gpHead);
    var grpRecord = el('div', 'fp-grp fp-grp-off', undefined, 'fpGrpRecord');
    var grHead = el('div', 'fp-grph');
    grHead.appendChild(el('span', 'fp-grpt', '📝 교제록에만 저장 (포스터 미반영)'));
    grHead.appendChild(el('span', 'fp-grpnote', '적어도 포스터 이미지에는 그려지지 않아요'));
    grpRecord.appendChild(grHead);
    var recBox = el('div', 'fp-offbox', undefined, 'fpOffBox');
    grpRecord.appendChild(recBox);
    formCol.appendChild(grpPoster);
    formCol.appendChild(grpRecord);

    /* ---------- 1) 모임 정보 (포스터 반영) ---------- */
    var s1 = fs('모임 정보', '포스터 상단'); grpPoster.appendChild(s1.box);
    var titleInp = null, placeInp = null, typeBox = null;
    var orgInp = textInput('fpOrg', e0.org || e0.deptName || e0.meetingName || opt.defaultOrg || '동행부', unified ? '예: 동행부' : '예: 동행부');
    /* 1225-50: 부서 교제록은 「부서 이름」 하나 — 별도 부서 이름 칸 없이 포스터 큰 제목·저장 deptName/org 에 연동 */
    /* 1225-59: 포스터 맨 위 큰 제목(fp-t1)과 「N 부서별교제」 문구(fp-kind)에 반영 */
    s1.box.appendChild(lab(unified ? '부서 이름' : '모임 이름', orgInp, '', '포스터 상단 큰 제목'));
    var dateInp = el('input', 'input fp-inp'); dateInp.type = 'date'; dateInp.id = 'fpDate';
    dateInp.value = validDate(e0.date) || today();
    s1.box.appendChild(lab('날짜', dateInp, '', '포스터 상단 날짜·요일'));
    if (!unified) {
      typeBox = el('div', 'fp-seg fp-type'); typeBox.setAttribute('role', 'radiogroup'); typeBox.setAttribute('aria-label', '교제 유형');
      segButtons(typeBox, [['전체교제', '전체교제'], ['부서별교제', '부서별교제']], state.type);
      s1.box.appendChild(el('div', 'fp-lt fp-vt', '교제 유형'));
      s1.box.appendChild(typeBox);
    }
    var deptNameInp = null, deptW = null;
    if (!unified) {
      deptNameInp = textInput('fpDeptName', e0.deptName || '', '예: 찬양부');
      deptW = lab('부서 이름', deptNameInp, 'fp-dw'); deptW.id = 'fpDeptW';
      deptW.hidden = state.type !== '부서별교제';
      s1.box.appendChild(deptW);
    }
    var speakerInp = textInput('fpSpeaker', e0.speaker || '', '강사 이름');
    s1.box.appendChild(lab('강사', speakerInp, '', '포스터 오늘의 말씀'));
    var topicInp = textInput('fpTopic', e0.topic || '', '예: 믿음으로 사는 청년');
    s1.box.appendChild(lab('말씀 주제', topicInp, '', '포스터 오늘의 말씀'));
    if (unified) {
      /* 1225-59: 제목(카드 표시)·장소·일정 연결은 포스터에 그려지지 않으므로 「교제록에만 저장 (포스터 미반영)」 그룹으로 이동 */
      titleInp = textInput('fpTitle', e0.title || '', '비우면 기본 제목 자동');
      recBox.appendChild(lab('제목 (카드 표시)', titleInp, '', '포스터 미반영', 'off'));
      recBox.appendChild(el('p', 'fp-hint', '교제록 카드 제목과 「교제 내용」 첫 줄 자동 문구에 쓰여요. 포스터에는 제목으로 따로 그려지지 않아요.')).id = 'fpTitleHint';
      placeInp = textInput('fpPlace', e0.place || '', '예: 교회 2층 청년부실');
      recBox.appendChild(lab('장소 (선택)', placeInp, '', '포스터 미반영', 'off'));
      recBox.appendChild(el('p', 'fp-hint', '교제록에만 저장되고 포스터에는 표시되지 않아요.')).id = 'fpPlaceHint';
    }
    if (unified && opt.eventLinkHtml) {
      var evBox = el('div', 'fp-eventbox', undefined, 'fpEventBox');
      var evRow = el('div', 'fp-lrow fp-lrow-top');
      evRow.appendChild(el('span', 'fp-lt', '일정 연결'));
      evRow.appendChild(el('span', 'fp-map off', '포스터 미반영'));
      evBox.appendChild(evRow);
      evBox.appendChild(el('p', 'fp-hint', '달력 일정과 교제록을 연결해요. 포스터에는 그려지지 않아요.')).id = 'fpEventHint';
      var evInner = el('div', 'fp-eventin'); evInner.id = 'fpEventIn'; evInner.innerHTML = opt.eventLinkHtml;
      evBox.appendChild(evInner);
      recBox.appendChild(evBox);
    }

    /* ---------- 2) 디자인 타입 (4종) ---------- */
    /* 1225-54: 디자인·색상 선택은 미리보기 바로 위(오른쪽 열/미리보기 앞)에 둔다 — 고르면 바로 아래 미리보기가 바뀌는 걸 한눈에 본다 */
    var s2 = fs('디자인 타입', '포스터 전체 디자인'); pvCol.appendChild(s2.box);
    var designBox = el('div', 'fp-seg fp-design'); designBox.setAttribute('role', 'radiogroup'); designBox.setAttribute('aria-label', '디자인 타입');
    segButtons(designBox, DESIGNS, state.design);
    s2.box.appendChild(designBox);

    /* ---------- 3) 포스터 색상 (프리셋 6종 + 직접 고르기) ---------- */
    var s3 = fs('포스터 색상', '포스터 전체 색상'); pvCol.appendChild(s3.box);
    var sw = el('div', 'fp-sw', undefined, 'fpSw'); sw.setAttribute('role', 'radiogroup'); sw.setAttribute('aria-label', '포스터 색상');
    var colorInp = el('input', 'fp-color', undefined, 'fpColor'); colorInp.type = 'color';
    colorInp.setAttribute('aria-label', '색상 직접 고르기'); colorInp.title = '직접 고르기';
    var swBtns = [];
    THEMES.forEach(function (t) {
      var b = el('button', 'fp-swbtn'); b.type = 'button';
      b.setAttribute('role', 'radio'); b.setAttribute('aria-label', t[0]); b.title = t[0];
      b.style.background = t[3]; b.setAttribute('data-theme', t[3]);
      b.setAttribute('aria-checked', 'false');
      sw.appendChild(b); swBtns.push(b);
    });
    sw.appendChild(colorInp);
    s3.box.appendChild(sw);
    s3.box.appendChild(el('p', 'fp-hint', '원하는 색이 없으면 오른쪽 끝의 색상 칸에서 직접 골라 보세요.'));

    /* ---------- 4) 참석자 (부서원 칩 + 형제 명단 · 자매 명단, 양방향 연동) ---------- */
    var s4 = fs('참석자', '포스터 참석자'); grpPoster.appendChild(s4.box);
    var cntEl = el('span', 'fp-fscnt', '', 'fpCnt');
    s4.head.appendChild(cntEl);
    s4.box.appendChild(el('p', 'fp-hint', unified
      ? '부서원은 위 칩을 눌러 선택하고, 손님은 아래 형제·자매 명단에 직접 적어 주세요. 이름은 쉼표·줄바꿈·띄어쓰기로 구분해요.'
      : '이름은 쉼표, 줄바꿈, 띄어쓰기로 구분해 주세요. 한쪽만 적어도 돼요.'));
    var chipsBox = null, chipCnt = null, memberPool = [], genderMap = {};
    if (unified) {
      memberPool = Array.isArray(opt.memberPool) ? opt.memberPool.slice() : [];
      genderMap = opt.memberGenders || {};
      var chipTools = el('div', 'people-tools');
      var allB = el('button', 'mini-btn', '✓ 전체 선택', 'fpChipAll'); allB.type = 'button';
      var noneB = el('button', 'mini-btn', '전체 해제', 'fpChipNone'); noneB.type = 'button';
      chipCnt = el('span', 'muted small people-count', '', 'fpChipCount');
      chipTools.appendChild(allB); chipTools.appendChild(noneB); chipTools.appendChild(chipCnt);
      s4.box.appendChild(chipTools);
      chipsBox = el('div', 'people-chips fp-chips', undefined, 'fpChips');
      memberPool.forEach(function (nm) {
        var g = genderMap[nm] || (/[bBsS]$/.test(nm) ? nm.slice(-1).toLowerCase() : 'b');
        var b = el('button', 'person-toggle fp-chip' + (g === 's' ? ' person-s' : ' person-b'), nm);
        b.type = 'button'; b.setAttribute('data-p', nm); b.setAttribute('aria-pressed', 'false');
        b.onclick = function () { toggleChip(nm); };
        chipsBox.appendChild(b);
      });
      if (!memberPool.length) chipsBox.appendChild(el('span', 'muted small', '등록된 부서원이 없습니다. 아래 형제·자매 명단에 직접 적어 주세요.'));
      s4.box.appendChild(chipsBox);
      allB.onclick = function () { setAllChips(true); };
      noneB.onclick = function () { setAllChips(false); };
    }
    /* 1225-50: 출석부 자동 연동 — 같은 날짜 출석부 참석자(출석·지각)만 칩·명단·총 인원·포스터에 반영 */
    var attMsg = null, attBtn = null;
    if (unified) {
      var attRow = el('div', 'fp-attrow');
      if (opt.attendanceFor && opt.canSave) {
        attBtn = el('button', 'btn small ghost fp-attload', '📋 출석부 불러오기', 'fpAttLoad'); attBtn.type = 'button';
        attRow.appendChild(attBtn);
      }
      attMsg = el('span', 'fp-attmsg', '', 'fpAttMsg'); attMsg.setAttribute('role', 'status');
      attRow.appendChild(attMsg);
      s4.box.appendChild(attRow);
    }
    var namesInp = area('fpNames', e0.names || '', '최성영b, 손탁안b', 2);
    s4.box.appendChild(lab('형제 명단', namesInp, '', '포스터 참석자'));
    var names2Inp = area('fpNames2', e0.names2 || '', '선가영s, 박인혜s', 2);
    s4.box.appendChild(lab('자매 명단', names2Inp, '', '포스터 참석자'));

    /* 이름 정규화(형제·자매 합쳐 중복 제거) — 미리보기·칩·저장이 모두 이 값 하나를 쓴다 */
    function dedupeNames(v1, v2) {
      var seen = {}, b = [], s = [];
      splitNames(v1).forEach(function (n) { if (!seen[n]) { seen[n] = 1; b.push(n); } });
      splitNames(v2).forEach(function (n) { if (!seen[n]) { seen[n] = 1; s.push(n); } });
      return { b: b, s: s };
    }
    function paintChips(st) {
      if (!chipsBox) return;
      var all = st.b.concat(st.s);
      Array.prototype.forEach.call(chipsBox.querySelectorAll('.fp-chip'), function (b) {
        var nm = b.getAttribute('data-p');
        var on = all.indexOf(nm) >= 0;
        b.classList.toggle('on', on);
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
        b.textContent = (on ? '✓ ' : '') + nm;
      });
      if (chipCnt) chipCnt.textContent = all.length + '명 선택';
    }
    function toggleChip(name) {
      var st = dedupeNames(namesInp.value, names2Inp.value);
      var i = st.b.indexOf(name);
      if (i >= 0) st.b.splice(i, 1);
      else if ((i = st.s.indexOf(name)) >= 0) st.s.splice(i, 1);
      else {
        var g = genderMap[name] || (/[bBsS]$/.test(name) ? name.slice(-1).toLowerCase() : 'b');
        if (g === 's') st.s.push(name); else st.b.push(name);
      }
      namesInp.value = st.b.join(', ');
      names2Inp.value = st.s.join(', ');
      render();
    }
    function setAllChips(on) {
      var st = dedupeNames(namesInp.value, names2Inp.value);
      if (on) {
        memberPool.forEach(function (nm) {
          if (st.b.indexOf(nm) >= 0 || st.s.indexOf(nm) >= 0) return;
          var g = genderMap[nm] || (/[bBsS]$/.test(nm) ? nm.slice(-1).toLowerCase() : 'b');
          if (g === 's') st.s.push(nm); else st.b.push(nm);
        });
      } else {
        st.b = st.b.filter(function (n) { return memberPool.indexOf(n) < 0; });
        st.s = st.s.filter(function (n) { return memberPool.indexOf(n) < 0; });
      }
      namesInp.value = st.b.join(', ');
      names2Inp.value = st.s.join(', ');
      render();
    }
    /* 1225-50: 출석부 연동 — replaceMembers=true 면 부서원 이름을 그 날짜 출석자로 바꾸되 손님(비부서원) 이름은 유지 */
    var lastAttDate = '';
    function applyAttendance(date, replaceMembers) {
      if (!unified || !opt.attendanceFor) return false;
      var dv = validDate(date) || date;
      var info = opt.attendanceFor(dv) || { date: dv, names: [], hasMarks: false };
      if (!info.hasMarks) { if (attMsg) attMsg.textContent = '해당 날짜 출석 기록이 없어요'; return false; }
      if (attMsg) attMsg.textContent = info.date + ' 출석부에서 ' + info.names.length + '명 불러옴';
      var cur = dedupeNames(namesInp.value, names2Inp.value);
      var b = cur.b.filter(function (n) { return !replaceMembers || memberPool.indexOf(n) < 0; });
      var s = cur.s.filter(function (n) { return !replaceMembers || memberPool.indexOf(n) < 0; });
      var add = { b: [], s: [] };
      info.names.forEach(function (nm) {
        var g = genderMap[nm] || (/[bBsS]$/.test(nm) ? nm.slice(-1).toLowerCase() : 'b');
        var arr = g === 's' ? add.s : add.b;
        if (arr.indexOf(nm) < 0) arr.push(nm);
      });
      add.b.forEach(function (n) { if (b.indexOf(n) < 0) b.push(n); });
      add.s.forEach(function (n) { if (s.indexOf(n) < 0) s.push(n); });
      namesInp.value = b.join(', ');
      names2Inp.value = s.join(', ');
      render();
      return true;
    }
    function syncAttOnDate() {
      var dv = validDate(dateInp.value);
      if (!dv || dv === lastAttDate) return;
      lastAttDate = dv;
      applyAttendance(dv, true);
    }
    if (attBtn) attBtn.onclick = function () { applyAttendance(validDate(dateInp.value), true); };

    /* ---------- 5) 단체사진 (최대 4장) + 사진 설명 ---------- */
    var s5 = fs('단체사진', '포스터 단체사진'); grpPoster.appendChild(s5.box);
    var prow = el('div', 'fp-prow');
    var photoLab = el('label', 'btn small ghost fp-photolab');
    var photoInp = el('input', 'fp-file'); photoInp.type = 'file'; photoInp.id = 'fpPhoto';
    photoInp.accept = 'image/*'; photoInp.multiple = true;
    photoLab.appendChild(photoInp);
    photoLab.appendChild(el('span', '', '사진 선택 (최대 4장)'));
    var photoName = el('span', 'fp-pname', '', 'fpPhotoName');
    var photoClear = el('button', 'btn small ghost fp-pclear', '사진 지우기', 'fpPhotoClear'); photoClear.type = 'button'; photoClear.hidden = true;
    prow.appendChild(photoLab); prow.appendChild(photoName); prow.appendChild(photoClear);
    prow.appendChild(el('span', 'fp-map', '포스터 단체사진'));
    s5.box.appendChild(prow);
    var capInp = textInput('fpCap', e0.cap || '', '예: 12월 교제 후 단체사진');
    s5.box.appendChild(lab('사진 설명 (선택)', capInp, '', '포스터 사진 아래 설명'));
    s5.box.appendChild(el('p', 'fp-hint', '사진은 작게 압축해 함께 저장돼요 (최대 4장)')).id = 'fpPhotoHint';

    /* ---------- 6) 교제 내용 (기존 교제록 body 와 같은 칸) ---------- */
    var s6 = fs('교제 내용', '포스터 교제 내용'); grpPoster.appendChild(s6.box);
    /* 1225-54: 첫 줄에 날짜·요일·제목 자동 연동 — 직접 고친 첫 줄·본문은 절대 덮어쓰지 않는다 */
    var contentAutoBtn = null;
    if (unified) {
      contentAutoBtn = el('button', 'mini-btn fp-content-auto', '↻ 날짜·제목 넣기', 'fpContentAutoBtn'); contentAutoBtn.type = 'button';
      s6.head.appendChild(contentAutoBtn);
    }
    var contentInp = area('fpContent', e0.content || '', '예: 말씀 후 부서별로 나눠 한 주간 은혜를 나눴어요.', 4);
    s6.box.appendChild(contentInp);
    if (unified) {
      s6.box.appendChild(el('p', 'fp-hint fp-content-hint', '첫 줄에 날짜·요일·제목이 자동으로 들어가요. 그 아래에 교제 나눔을 적어 주세요.'));
      var contentHint = s6.box.lastChild;

      function contentAutoTitle() {
        var custom = titleInp ? trim(titleInp.value) : '';
        if (custom) return custom;
        var o = trim(orgInp.value) || opt.defaultOrg || '동행부';
        return o + ' 부서별교제';
      }
      var contentAutoLine = function () {
        var dv = validDate(dateInp.value);
        if (!dv) return '';
        var y = +dv.slice(0, 4), m = +dv.slice(5, 7), d = +dv.slice(8, 10);
        return y + '년 ' + m + '월 ' + d + '일 (' + DOW[new Date(y, m - 1, d).getDay()] + ') ' + contentAutoTitle();
      };
      function contentLines(v) { return String(v == null ? '' : v).replace(/\r\n?/g, '\n').split('\n'); }
      var lastAutoLine = '';
      /* 날짜·제목이 바뀌면: 교제 내용이 비어 있거나 첫 줄이 직전 자동 줄과 같을 때만 첫 줄을 갱신(아래 본문 보존) */
      var syncContentAutoLine = function () {
        var line = contentAutoLine(); if (!line) return;
        var cur = String(contentInp.value || '');
        if (!cur.trim()) { contentInp.value = line; lastAutoLine = line; lastAutoLine = line; return; }
        var lines = contentLines(cur);
        if (lastAutoLine && trim(lines[0]) === lastAutoLine && line !== lastAutoLine) {
          lines[0] = line;
          contentInp.value = lines.join('\n');
          lastAutoLine = line;
        }
      };
      /* ↻ 날짜·제목 넣기: 비어 있으면 첫 줄로, 자동 줄이면 새 줄로 바꾸고, 직접 쓴 본문이 있으면 지우지 않고 맨 위에 붙인다 */
      var applyContentAutoLine = function () {
        var line = contentAutoLine(); if (!line) return;
        var cur = String(contentInp.value || '');
        if (!cur.trim()) contentInp.value = line;
        else {
          var lines = contentLines(cur);
          if (trim(lines[0]) === line) { /* 이미 최신 자동 줄 */ }
          else if (lastAutoLine && trim(lines[0]) === lastAutoLine) { lines[0] = line; contentInp.value = lines.join('\n'); }
          else contentInp.value = line + '\n' + cur;
        }
        lastAutoLine = line;
        render();
      };
      /* 초기값: 새 기록은 첫 줄 자동, 기존 글은 저장된 본문 그대로 두고 첫 줄이 자동 줄과 같을 때만 추적한다 */
      lastAutoLine = contentAutoLine();
      if (!trim(contentInp.value)) contentInp.value = lastAutoLine;
      [dateInp, titleInp, orgInp].forEach(function (inx) {
        if (!inx) return;
        inx.addEventListener('input', syncContentAutoLine);
        inx.addEventListener('change', syncContentAutoLine);
      });
      if (contentAutoBtn) contentAutoBtn.onclick = applyContentAutoLine;
      if (contentHint) contentHint.id = 'fpContentHint';
    }

    /* ---------- 7) 기도 부탁 (행 추가/삭제, 부서원 이름 자동완성) ---------- */
    var s7 = fs('기도 부탁', '포스터 기도 부탁'); grpPoster.appendChild(s7.box);
    s7.box.appendChild(el('p', 'fp-hint', '이름과 기도제목을 적어 주세요. 행을 추가해서 여러 명을 넣을 수 있어요.'));
    var rosterList = document.createElement('datalist'); rosterList.id = 'fpRoster';
    var rosterNames = [], seenR = {};
    (Array.isArray(opt.roster) ? opt.roster : []).forEach(function (nm) {
      nm = String(nm || '').trim();
      if (nm && !seenR[nm]) { seenR[nm] = 1; rosterNames.push(nm); }
    });
    rosterNames.forEach(function (nm) { var o = document.createElement('option'); o.value = nm; rosterList.appendChild(o); });
    s7.box.appendChild(rosterList);
    var prayRowsBox = el('div', 'fp-prays', undefined, 'fpPrayRows');
    s7.box.appendChild(prayRowsBox);
    var addPrayB = el('button', 'btn small ghost fp-addpray', '+ 기도 부탁 추가', 'fpAddPray'); addPrayB.type = 'button';
    s7.box.appendChild(addPrayB);

    function prayRow(name, req) {
      var d = el('div', 'fp-pr');
      var n = el('input', 'input fp-pn'); n.type = 'text'; n.placeholder = '이름'; n.value = name || '';
      n.setAttribute('list', 'fpRoster'); n.setAttribute('aria-label', '기도 부탁 이름');
      var q = el('input', 'input fp-pq'); q.type = 'text'; q.placeholder = '기도제목'; q.value = req || '';
      q.setAttribute('aria-label', '기도제목');
      var x = el('button', 'btn small ghost fp-prdel', '삭제'); x.type = 'button';
      x.onclick = function () { if (d.parentNode) d.parentNode.removeChild(d); render(); };
      d.appendChild(n); d.appendChild(q); d.appendChild(x);
      return d;
    }
    initPray.forEach(function (p) { prayRowsBox.appendChild(prayRow(p[0], p[1])); });
    addPrayB.onclick = function () { prayRowsBox.appendChild(prayRow('', '')); render(); };
    function getPray() {
      var out = [];
      Array.prototype.forEach.call(prayRowsBox.querySelectorAll('.fp-pr'), function (r) {
        var nm = trim(r.querySelector('.fp-pn').value), q = trim(r.querySelector('.fp-pq').value);
        if (nm || q) out.push([nm, q]);
      });
      return out;
    }

    /* ---------- 8) 교제록 서버 저장 (권한 있을 때만) ---------- */
    var dbSaveB = null, dbMsg = null;
    if (opt.canSave) {
      dbSaveB = el('button', 'btn primary fp-dbsave', opt.saveLabel || (isNew ? '💾 교제록 저장' : '💾 수정 저장'), 'fpDbSave'); dbSaveB.type = 'button';
      dbMsg = el('span', 'fp-dbmsg', '', 'fpDbMsg'); dbMsg.setAttribute('role', 'status');
      if (unified) { footActs.appendChild(dbSaveB); footMsg.appendChild(dbMsg); }
      else {
        var s8 = el('div', 'fp-savebox');
        s8.appendChild(dbSaveB); s8.appendChild(dbMsg);
        formCol.appendChild(s8);
      }
      dbSaveB.onclick = function () {
        var dv = validDate(dateInp.value);
        if (!dv) { C.toast('날짜를 선택하세요.', 'error'); return; }
        dbSaveB.disabled = true; dbMsg.textContent = '저장하는 중…';
        fitPhotosTotal(photos).then(function (safePhotos) {
          photos = safePhotos; syncPhotos();
          return opt.onSave(collect());
        }).then(function (res) {
          dbMsg.textContent = '저장했어요.';
          savedOk = true;
          closeNow(false);
          if (opt.onSaved) { try { opt.onSaved(res); } catch (e) {} }
        }, function (err) {
          dbSaveB.disabled = false;
          dbMsg.textContent = '저장하지 못했어요.' + (err && err.message ? ' ' + err.message : '');
        });
      };
    } else {
      formCol.appendChild(el('p', 'fp-rohint', '보기 전용 — 저장은 이 교제록을 작성한 사람이나 임원만 할 수 있어요. 포스터 이미지는 자유롭게 저장할 수 있어요.'));
    }

    /* ---------- 포스터 미리보기 (참고 페이지와 같은 구조, 값이 있는 섹션만 보인다) ---------- */
    pvCol.appendChild(el('div', 'fp-pvhd', '교제록 포스터 미리보기'));
    var pv = el('div', 'fp-pv', undefined, 'fpPoster');
    pv.setAttribute('data-design', state.design);
    pvCol.appendChild(pv);

    function card(id) {
      var cd = el('div', 'fp-cd'); if (id) cd.id = id;
      var inn = el('div', 'fp-in');
      var pill = el('span', 'fp-pill');
      inn.appendChild(pill);
      cd.appendChild(inn);
      return { cd: cd, in: inn, pill: pill };
    }
    /* 1) 날짜·모임 이름·교제록·유형·참석자 */
    var c1 = card('');
    var pDate = el('span', 'fp-pill', '--.--.--', 'fpPDate');
    c1.in.replaceChild(pDate, c1.pill);
    var pOrg = el('div', 'fp-t1', '', 'fpPOrg');
    var pT2 = el('div', 'fp-t2', '교제록');
    var pKind = el('div', 'fp-kind', '', 'fpPKind');
    var pAtt = el('div', 'fp-att', undefined, 'fpPAtt'); pAtt.hidden = true;
    pAtt.appendChild(el('span', 'fp-dk', '함께해 주신 형제자매님들'));
    var pL1 = el('p', 'fp-nm', undefined, 'fpPL1');
    var pL2 = el('p', 'fp-nm', undefined, 'fpPL2');
    var pN = el('p', 'fp-nm fp-pn', undefined, 'fpPN');
    pAtt.appendChild(pL1); pAtt.appendChild(pL2); pAtt.appendChild(pN);
    c1.in.appendChild(pOrg); c1.in.appendChild(pT2); c1.in.appendChild(pKind); c1.in.appendChild(pAtt);
    pv.appendChild(c1.cd);

    /* 2) 오늘의 말씀 */
    var cW = card('fpPWord'); cW.cd.hidden = true;
    cW.pill.textContent = '오늘의 말씀';
    var pTopic = el('h4', 'fp-topic', '', 'fpPTopic');
    var pSpk = el('p', 'fp-spk', '', 'fpPSpk');
    cW.in.appendChild(pTopic); cW.in.appendChild(pSpk);
    pv.appendChild(cW.cd);

    /* 3) 단체사진 */
    var cP = card('fpPPhoto'); cP.cd.hidden = true;
    cP.pill.textContent = '단체사진';
    var pPics = el('div', 'fp-pics', undefined, 'fpPPics');
    var pCap = el('p', 'fp-cap', '', 'fpPCap'); pCap.hidden = true;
    cP.in.appendChild(pPics); cP.in.appendChild(pCap);
    pv.appendChild(cP.cd);

    /* 4) 교제 내용 */
    var cC = card('fpPContent'); cC.cd.hidden = true;
    cC.pill.textContent = '교제 내용';
    var pContent = el('p', 'fp-bd', '', 'fpPContentText');
    cC.in.appendChild(pContent);
    pv.appendChild(cC.cd);

    /* 5) 기도 부탁 */
    var cR = card('fpPPray'); cR.cd.hidden = true;
    cR.pill.textContent = '기도 부탁';
    var pPrayList = el('ul', 'fp-pray', undefined, 'fpPPrayList');
    cR.in.appendChild(pPrayList);
    pv.appendChild(cR.cd);

    /* 이미지 저장 버튼 — 통합 화면은 하단 고정 바, 그 외 포스터는 미리보기 아래 */
    var saveImgB = el('button', 'btn ' + (unified ? 'ghost' : 'primary') + ' fp-saveimg', '포스터 이미지로 저장', 'fpSaveImg'); saveImgB.type = 'button';
    var saveMsg = el('p', 'fp-savemsg', '', 'fpSaveMsg'); saveMsg.setAttribute('role', 'status');
    if (unified) {
      if (dbSaveB) footActs.insertBefore(saveImgB, dbSaveB); else footActs.appendChild(saveImgB);
      footMsg.insertBefore(saveMsg, dbMsg || null);
    } else {
      var savRow = el('div', 'fp-savrow');
      savRow.appendChild(saveImgB);
      pvCol.appendChild(savRow);
      pvCol.appendChild(saveMsg);
    }

    /* ---------- 동작 ---------- */
    function fit() {
      var w = pv.clientWidth;
      pv.style.fontSize = (w ? w / 28 : 12) + 'px';
    }
    function onResize() {
      if (ov.isConnected === false) { window.removeEventListener('resize', onResize); return; }
      fit();
    }

    function setTheme(y, yb, am) {
      pv.style.setProperty('--y', y);
      pv.style.setProperty('--yb', yb);
      pv.style.setProperty('--am', am);
      state.theme = am;
      pv.setAttribute('data-color', am);
    }
    function pickSwatch(on) {
      swBtns.forEach(function (b) { b.setAttribute('aria-checked', b === on ? 'true' : 'false'); });
    }
    function applyPreset(idx) {
      var t = THEMES[idx];
      setTheme(t[1], t[2], t[3]);
      pickSwatch(swBtns[idx]);
      colorInp.value = t[3];
    }
    function applyCustom(hex) {
      var c = hex6(hex) || DEF_THEME;
      setTheme(mix(c, 0.65), mix(c, 0.35), c);
      pickSwatch(null);
    }
    swBtns.forEach(function (b, i) { b.onclick = function () { applyPreset(i); }; });
    colorInp.oninput = function () { applyCustom(colorInp.value); };

    function render() {
      var org = trim(orgInp.value) || opt.defaultOrg || '교제록';
      if (unified) {
        /* 1225-50: 부서 이름(입력칸) 하나가 포스터 큰 제목(pOrg)·「N 부서별교제」 문구에 함께 반영 */
        var dnOrg = org || '동행부';
        pKind.textContent = dnOrg + ' 부서별교제';
        if (titleInp) titleInp.placeholder = '비우면 "' + dnOrg + ' 부서별교제"';
      } else {
        var dn = deptNameInp ? trim(deptNameInp.value) : '';
        deptW.hidden = state.type !== '부서별교제';
        pKind.textContent = state.type === '부서별교제' ? (dn ? dn + ' 부서별교제' : '부서별교제') : '전체교제';
      }
      pOrg.textContent = org;
      var dv = validDate(dateInp.value);
      if (dv) {
        var y = +dv.slice(0, 4), m = +dv.slice(5, 7), d = +dv.slice(8, 10);
        pDate.textContent = p2(y % 100) + '.' + p2(m) + '.' + p2(d) + ' (' + DOW[new Date(y, m - 1, d).getDay()] + ')';
      } else pDate.textContent = '--.--.--';

      var tp = trim(topicInp.value), sp = trim(speakerInp.value);
      cW.cd.hidden = !(tp || sp);
      pTopic.hidden = !tp; pTopic.textContent = tp;
      pSpk.hidden = !sp; pSpk.textContent = sp ? '강사 ' + sp : '';

      var ct = trim(contentInp.value);
      cC.cd.hidden = !ct; pContent.textContent = ct;

      cP.cd.hidden = !photos.length;
      pPics.textContent = '';
      photos.forEach(function (u) {
        var ph = el('div', 'fp-ph');
        var im = document.createElement('img'); im.src = u; im.alt = '단체사진';
        ph.appendChild(im); pPics.appendChild(ph);
      });
      var cp = trim(capInp.value);
      if (cp && photos.length) { pCap.hidden = false; pCap.textContent = cp; } else { pCap.hidden = true; pCap.textContent = ''; }

      var ns = dedupeNames(namesInp.value, names2Inp.value), a = ns.b, b = ns.s, n = a.length + b.length;
      paintChips(ns);
      cntEl.textContent = n ? n + '명' : '';
      pAtt.hidden = !n;
      pL1.hidden = !a.length; pL1.textContent = a.length ? '형제 : ' + a.join(', ') : '';
      pL2.hidden = !b.length; pL2.textContent = b.length ? '자매 : ' + b.join(', ') : '';
      pN.textContent = n ? '총 ' + n + '명' : '';

      var items = getPray();
      cR.cd.hidden = !items.length;
      pPrayList.textContent = '';
      items.forEach(function (it) {
        var li = document.createElement('li');
        if (it[0]) { var bb = document.createElement('b'); bb.textContent = it[0]; li.appendChild(bb); }
        li.appendChild(document.createTextNode((it[0] && it[1] ? ' — ' : '') + it[1]));
        pPrayList.appendChild(li);
      });

      fit();
    }

    function collect() {
      var ns = dedupeNames(namesInp.value, names2Inp.value);
      var o = {
        org: trim(orgInp.value),
        date: validDate(dateInp.value),
        type: unified ? '부서별교제' : state.type,
        deptName: unified ? (trim(orgInp.value) || '동행부') : (state.type === '부서별교제' ? trim(deptNameInp.value) : ''),
        meetingName: unified ? (trim(orgInp.value) || '동행부') : '',
        speaker: trim(speakerInp.value),
        topic: trim(topicInp.value),
        design: state.design,
        theme: state.theme,
        names: ns.b.join(', '),
        names2: ns.s.join(', '),
        cap: trim(capInp.value),
        content: trim(contentInp.value),
        pray: getPray(),
        photos: photos.slice()
      };
      if (unified) {
        o.title = titleInp ? trim(titleInp.value) : '';
        o.place = placeInp ? trim(placeInp.value) : '';
        var sel = document.getElementById('fExistingEvent');
        /* 1225-61: 연결 일정은 fellowship.js 의 연결 상태(해제·교체 반영)를 읽는다 */
        o.eventId = (typeof opt.getEventId === 'function') ? (opt.getEventId() || '') : ((opt.linkedEventId || '') || (sel && sel.value ? sel.value : ''));
        var also = document.getElementById('fAlsoEvent');
        o.alsoEvent = !o.eventId && !!(also && also.checked);
        var et = document.getElementById('fEventType');
        o.eventTypeId = o.alsoEvent && et ? et.value : '';
      }
      return o;
    }
    opt.collect = collect; /* 검증용 */

    /* 교제 유형 세그먼트 (통합 부서 교제록은 부서별교제 고정 — 버튼 없음) */
    if (typeBox) typeBox.addEventListener('click', function (ev) {
      var b = ev.target && ev.target.closest ? ev.target.closest('button[data-val]') : null;
      if (!b) return;
      state.type = b.getAttribute('data-val') === '부서별교제' ? '부서별교제' : '전체교제';
      paintSeg(typeBox, b);
      render();
      if (state.type === '부서별교제' && deptNameInp) { try { deptNameInp.focus(); } catch (x) {} }
    });
    /* 디자인 타입 세그먼트 */
    designBox.addEventListener('click', function (ev) {
      var b = ev.target && ev.target.closest ? ev.target.closest('button[data-val]') : null;
      if (!b) return;
      state.design = b.getAttribute('data-val');
      pv.setAttribute('data-design', state.design);
      paintSeg(designBox, b);
      fit();
    });

    /* 단체사진: 강하게 압축해 JPEG data URL 로(긴 변 800px · 품질 0.65 · 1장 ~120KB 이하 목표) → 미리보기·저장 */
    function resizePhoto(file) {
      return new Promise(function (res) {
        var u, im;
        try { u = URL.createObjectURL(file); im = new Image(); } catch (x) { res(''); return; }
        im.onload = function () {
          try {
            var r = Math.min(1, PHOTO.maxSide / Math.max(im.width, im.height, 1));
            var c = document.createElement('canvas');
            c.width = Math.max(1, Math.round(im.width * r)); c.height = Math.max(1, Math.round(im.height * r));
            c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
            try { URL.revokeObjectURL(u); } catch (x) {}
            var out = c.toDataURL('image/jpeg', PHOTO.quality);
            /* 한 장이 너무 크면(약 120KB 초과) 품질을 더 낮춰 한 번 더 압축 */
            if (out.length > PHOTO.oneMax) out = c.toDataURL('image/jpeg', PHOTO.fallbackQ);
            res(out);
          } catch (x) { res(''); }
        };
        im.onerror = function () { try { URL.revokeObjectURL(u); } catch (x) {} res(''); };
        im.src = u;
      });
    }
    function syncPhotos() {
      photoName.textContent = photos.length ? photos.length + '장 선택됨' : '';
      photoClear.hidden = !photos.length;
      render();
    }
    photoInp.onchange = function () {
      var files = Array.prototype.slice.call(photoInp.files || []).slice(0, 4);
      if (!files.length) { return; }
      Promise.all(files.map(resizePhoto)).then(function (arr) {
        photos = arr.filter(Boolean);
        syncPhotos();
      });
    };
    photoClear.onclick = function () { photos = []; try { photoInp.value = ''; } catch (x) {} syncPhotos(); };

    /* 포스터 이미지로 저장 — html2canvas 는 지금 처음 불러온다 */
    saveImgB.onclick = function () {
      saveMsg.textContent = '';
      saveImgB.disabled = true; saveMsg.textContent = '이미지를 만드는 중…';
      var fname = '교제록_' + (validDate(dateInp.value) || 'poster') + '.png';
      exportPng(pv, fname).then(function (msg) {
        saveMsg.textContent = msg;
      }, function () {
        saveMsg.textContent = '이미지를 만들지 못했어요. 화면을 캡처해 저장해 주세요.';
      }).then(function () { saveImgB.disabled = false; });
    };

    formCol.addEventListener('input', render);
    formCol.addEventListener('change', render);

    /* 닫기 — TG.pushLayer 등록: 뒤로가기(popstate)면 포스터만 닫힌다 */
    var closed = false, savedOk = false;
    function closeNow(fromPop) {
      if (closed) return; closed = true;
      window.removeEventListener('resize', onResize);
      document.body.classList.remove('fp-open');
      if (!fromPop) {
        var ly = C.dropLayer ? C.dropLayer('fposter') : null;
        if (ly && C._releaseHistory) C._releaseHistory(ly);
      }
      if (ov.parentNode) ov.parentNode.removeChild(ov);
      if (opt.onClose) { try { opt.onClose(savedOk); } catch (x) {} }
    }
    closeB.onclick = function () { closeNow(false); };
    ov.onclick = function (ev) { if (ev.target === ov) closeNow(false); };

    /* 초기 색상: 저장된 theme 이 프리셋이면 그 색, 아니면 직접 고른 색으로 */
    var hitIdx = -1;
    THEMES.forEach(function (t, i) { if (low(t[3]) === low(state.theme)) hitIdx = i; });
    if (hitIdx >= 0) applyPreset(hitIdx); else applyCustom(state.theme);

    document.body.appendChild(ov);
    document.body.classList.add('fp-open');
    if (C.pushLayer) C.pushLayer({ id: 'fposter', close: function () { closeNow(true); } });
    window.addEventListener('resize', onResize);

    render();
    syncPhotos();
    /* 1225-50: 새 기록은 기본 날짜 출석부 참석자를 처음부터 자동 등록, 기존 글은 열자마자 덮어쓰지 않고 날짜 변경·출석부 불러오기 때만 연동 */
    if (unified && opt.attendanceFor) {
      dateInp.addEventListener('change', syncAttOnDate);
      dateInp.addEventListener('input', syncAttOnDate);
      var d0 = validDate(dateInp.value) || '';
      lastAttDate = d0;
      if (isNew && d0) applyAttendance(d0, true);
    }
    try { body.scrollTop = 0; } catch (x) {}
  }

  window.TGPoster = { open: open, THEMES: THEMES, DESIGNS: DESIGNS, mix: mix, splitNames: splitNames, staticPv: staticPv, staticPvHtml: staticPvHtml, fitStatic: fitStatic, saveImage: saveImage, PHOTO: PHOTO, fitPhotos: fitPhotosTotal, shrinkDataUrl: shrinkDataUrl };
})();
