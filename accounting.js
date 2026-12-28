/* 동행부 앱 — 회계: 달별 수입·지출 2단 장부 · 이월/누적 정산 · PDF(인쇄) (together_accounting) */
(function () {
  'use strict';
  var C = TG;
  var A = {};
  C.accounting = A;

  A.TYPE = {
    income: { label: '수입', cls: 'income', sign: '+' },
    expense: { label: '지출', cls: 'expense', sign: '−' }
  };
  A.state = { month: '', duesYear: 0, ledgerEdit: false, ledgerEditBy: '' };
  A.form = null;
  A.duesEdit = null;

  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function validYm(ym) { return /^\d{4}-(0[1-9]|1[0-2])$/.test(String(ym || '')); }
  A.isYm = validYm;
  A.todayYm = function () { return C.today().slice(0, 7); };

  A.ensureMonth = function () {
    if (!validYm(A.state.month)) A.state.month = A.todayYm();
    return A.state.month;
  };

  A.monthLabel = function (ym) {
    if (!validYm(ym)) ym = A.ensureMonth();
    var p = ym.split('-');
    return p[0] + '년 ' + (+p[1]) + '월';
  };

  /* ---------------- 조회 · 집계 ---------------- */
  A.entries = function () {
    var out = [];
    var col = C.data.together_accounting || {};
    for (var k in col) {
      var e = col[k]; if (!e || !C.isYmd(e.date)) continue;
      out.push({
        id: k,
        type: e.type === 'expense' ? 'expense' : 'income',
        date: e.date,
        ledgerYm: validYm(e.ledgerYm) ? e.ledgerYm : e.date.slice(0, 7),
        title: String(e.title || ''),
        amount: Math.max(0, Math.round(Number(e.amount) || 0)),
        memo: String(e.memo || ''),
        authorKey: e.authorKey || '',
        authorName: e.authorName || '',
        source: e.source || '',
        duesRef: (e.duesRef && typeof e.duesRef === 'object') ? e.duesRef : null,
        createdAt: e.createdAt || 0,
        updatedAt: e.updatedAt || 0
      });
    }
    out.sort(function (a, b) { return (a.date || '').localeCompare(b.date || '') || (a.createdAt || 0) - (b.createdAt || 0); });
    return out;
  };

  /* 내역이 속한 장부 월 — 기입할 때 보고 있던 장부(ledgerYm). 옛 내역은 날짜의 달이 장부다. */
  A.ledgerYmOf = function (e) {
    if (e && validYm(e.ledgerYm)) return e.ledgerYm;
    return e && C.isYmd(e.date) ? e.date.slice(0, 7) : '';
  };

  A.listMonth = function (ym) {
    if (!validYm(ym)) ym = A.ensureMonth();
    var income = [], expense = [];
    A.entries().forEach(function (e) {
      if (e.ledgerYm !== ym) return;
      (e.type === 'expense' ? expense : income).push(e);
    });
    return { income: income, expense: expense };
  };

  /* 당월 합계 · 전월 이월 잔액(이 달 이전 모든 기록 수입−지출) · 누적 수입/지출(이 달 말까지) · 현재 잔액(이월 포함) */
  A.summary = function (ym) {
    if (!validYm(ym)) ym = A.ensureMonth();
    var monthIncome = 0, monthExpense = 0, prevIncome = 0, prevExpense = 0, cumIncome = 0, cumExpense = 0;
    A.entries().forEach(function (e) {
      var eym = e.ledgerYm;
      if (eym > ym) return;
      if (e.type === 'income') cumIncome += e.amount; else cumExpense += e.amount;
      if (eym === ym) { if (e.type === 'income') monthIncome += e.amount; else monthExpense += e.amount; }
      else { if (e.type === 'income') prevIncome += e.amount; else prevExpense += e.amount; }
    });
    return {
      month: ym,
      monthIncome: monthIncome,
      monthExpense: monthExpense,
      monthNet: monthIncome - monthExpense,
      prevCarry: prevIncome - prevExpense,
      cumIncome: cumIncome,
      cumExpense: cumExpense,
      balance: cumIncome - cumExpense
    };
  };

  A.canEdit = function () { return C.auth.isOfficer(); };
  /* 1223-15: 수입·지출 장부는 기본 보기 전용 — 오너·관리자·임원이 ✏️ 수정을 눌렀을 때만 편집 모드 */
  A.isLedgerEditing = function () {
    var me = C.auth.me ? C.auth.me() : null;
    return !!A.state.ledgerEdit && A.canEdit() && !!me && A.state.ledgerEditBy === me.key;
  };
  A.startLedgerEdit = function () {
    if (!A.canEdit()) { C.toast('수입·지출 수정은 오너·관리자·임원만 할 수 있습니다.', 'info'); return false; }
    var me = C.auth.me() || {};
    A.state.ledgerEdit = true;
    A.state.ledgerEditBy = me.key || '';
    A.render(C.$('app'));
    return true;
  };
  A.endLedgerEdit = function () {
    A.state.ledgerEdit = false;
    A.state.ledgerEditBy = '';
    A.render(C.$('app'));
    return true;
  };
  A.num = function (n) { return (Number(n) || 0).toLocaleString('ko-KR'); };

  /* ---------------- 월 이동 · 렌더 ---------------- */
  A.setMonth = function (ym) {
    if (!validYm(ym)) { A.render(C.$('app')); return; }
    A.state.month = ym;
    if (C.saveRoute) C.saveRoute();
    A.render(C.$('app'));
  };

  A.stepMonth = function (n) {
    var cur = A.ensureMonth().split('-');
    var d = new Date(+cur[0], +cur[1] - 1 + (Number(n) || 0), 1);
    A.state.month = d.getFullYear() + '-' + pad2(d.getMonth() + 1);
    if (C.saveRoute) C.saveRoute();
    A.render(C.$('app'));
  };
  /* 1223-22: 회계 화면 상태 — 장부 선택 월·회비 납입 현황 연도 */
  A.viewState = function () {
    return { ym: A.ensureMonth(), duesYear: A.duesYear() };
  };
  A.restoreViewState = function (v) {
    if (!v || typeof v !== 'object') return false;
    if (validYm(v.ym)) A.state.month = v.ym;
    var y = Number(v.duesYear);
    if (isFinite(y) && y >= 2000 && y <= 2100) A.state.duesYear = y;
    return true;
  };

  function rowHtml(e, editing) {
    var t = A.TYPE[e.type] || A.TYPE.income;
    var d = e.date.slice(5, 7) + '/' + e.date.slice(8, 10);
    var row = '<button type="button" class="acc-row acc-row-' + t.cls + '" data-id="' + C.esc(e.id) + '" data-type="' + t.cls + '" onclick="TG.accounting.rowClick(\'' + C.esc(e.id) + '\')" title="' + C.esc(e.title || '') + '">' +
      '<span class="acc-row-date">' + d + '</span>' +
      '<span class="acc-row-amt">' + t.sign + A.num(e.amount) + '원</span>' +
      '<span class="acc-row-title">' + (e.source === 'dues' ? '<span class="acc-auto-badge">자동·회비</span> ' : '') + C.esc(e.title || '(내역 없음)') + (e.memo ? ' <span class="acc-memo-ico" aria-label="메모 있음">📝</span>' : '') + '</span>' +
      '</button>';
    if (!editing) return row;
    return '<div class="acc-row-wrap">' + row +
      '<div class="acc-row-acts">' +
        '<button type="button" class="mini-btn acc-row-edit" data-edit="' + C.esc(e.id) + '" aria-label="' + C.esc((e.title || '내역') + ' 수정') + '" onclick="TG.accounting.openForm(\'' + t.cls + '\',\'' + C.esc(e.id) + '\')">✏️</button>' +
        '<button type="button" class="mini-btn danger acc-row-del" data-del="' + C.esc(e.id) + '" aria-label="' + C.esc((e.title || '내역') + ' 삭제') + '" onclick="TG.accounting.confirmDelete(\'' + C.esc(e.id) + '\')">🗑</button>' +
      '</div></div>';
  }

  function colHtml(type, list, total, editing) {
    var t = A.TYPE[type];
    var cap = type === 'income' ? 'Income' : 'Expense';
    var rows = list.length ? list.map(function (e) { return rowHtml(e, editing); }).join('') : '<div class="acc-empty">내역이 없습니다</div>';
    return '<section class="acc-col acc-col-' + t.cls + '" id="acc' + cap + 'Col">' +
      '<div class="acc-col-head"><span class="acc-col-dot"></span>' + t.label + ' <span class="acc-col-count">' + list.length + '건</span></div>' +
      '<div class="acc-list" id="acc' + cap + 'List">' + rows + '</div>' +
      '<div class="acc-col-foot"><span>당월 ' + t.label + ' 합계</span><b id="acc' + cap + 'Total">' + C.won(total) + '</b></div>' +
      '</section>';
  }

  /* 1223-14: PDF·엑셀 내역 칸에는 [자동·회비] 배지·자동연동 문구를 절대 출력하지 않고
     실제 적힌 내역명(title)·메모(memo)만 깔끔하게 출력한다. */
  A.printCleanText = function (s) {
    var raw = String(s == null ? '' : s)
      .replace(/\[?\s*자동\s*[·ㆍ•.]?\s*회비\s*\]?/g, ' ')
      .replace(/회비\s*납입\s*현황\s*자동\s*연동/g, ' ')
      .replace(/자동\s*연동/g, ' ');
    /* 메모 줄바꿈은 보존하고, 줄마다 앞뒤 공백과 연속 공백만 정리 */
    return raw.split('\n').map(function (line) {
      return line.replace(/[ \t]+/g, ' ').replace(/^ +| +$/g, '');
    }).filter(function (line) { return line.length > 0; }).join('\n');
  };
  A.printTitleOf = function (e) {
    if (!e) return '';
    return A.printCleanText(e.title || '');
  };
  A.printMemoOf = function (e) {
    if (!e) return '';
    var raw = String(e.memo == null ? '' : e.memo);
    if (!raw.trim()) return '';
    /* 회비 자동 생성 메모('회비 납입 현황 자동 연동')는 내역이 아니라 연동 표시이므로 출력하지 않는다 */
    if (e.source === 'dues' && /^\s*회비\s*납입\s*현황\s*자동\s*연동\s*$/.test(raw)) return '';
    return A.printCleanText(raw);
  };
  function printTableHtml(type, list, total) {
    var t = A.TYPE[type];
    var cap = type === 'income' ? 'Income' : 'Expense';
    var rows = list.length ? list.map(function (e) {
      var memo = A.printMemoOf(e);
      return '<tr><td class="ap-date">' + e.date.slice(5).replace('-', '/') + '</td>' +
        '<td class="ap-title">' + C.esc(A.printTitleOf(e)) + (memo ? '<div class="ap-memo">' + C.esc(memo) + '</div>' : '') + '</td>' +
        '<td class="ap-amt">' + A.num(e.amount) + '</td></tr>';
    }).join('') : '<tr><td colspan="3" class="ap-none">내역 없음</td></tr>';
    return '<div class="ap-col ap-col-' + t.cls + '">' +
      '<div class="ap-col-title">' + t.label + '</div>' +
      '<table class="ap-tbl" id="accPrint' + cap + 'Tbl"><colgroup><col class="ap-c-date"><col class="ap-c-title"><col class="ap-c-amt"></colgroup><thead><tr><th>날짜</th><th>내역</th><th class="ap-amt">금액</th></tr></thead>' +
      '<tbody>' + rows + '</tbody>' +
      '<tfoot><tr><th colspan="2">당월 ' + t.label + ' 합계</th><td class="ap-amt">' + A.num(total) + '</td></tr></tfoot></table></div>';
  }

  A.printHtml = function (ym, list, s, me) {
    var label = A.monthLabel(ym);
    var outDate = C.today().replace(/-/g, '.');
    var wrName = me ? (me.name || me.id || '') : '';
    var sumRows = [
      ['전월 이월 잔액', s.prevCarry],
      ['당월 수입 합계', s.monthIncome],
      ['당월 지출 합계', s.monthExpense],
      ['당월 수지 (수입 − 지출)', s.monthNet],
      ['누적 수입 (' + label + ' 말까지)', s.cumIncome],
      ['누적 지출 (' + label + ' 말까지)', s.cumExpense]
    ];
    return '<div class="ap-head">' +
        '<h1>광양교회 청년회 동행부 회계장부 · ' + label + '</h1>' +
        '<div class="ap-meta">출력일: ' + outDate + ' · 작성자: ' + C.esc(wrName) + ' · 단위: 원</div>' +
      '</div>' +
      '<div class="ap-cols">' + printTableHtml('income', list.income, s.monthIncome) + printTableHtml('expense', list.expense, s.monthExpense) + '</div>' +
      '<div class="ap-sum-wrap"><div class="ap-sum-title">이월 · 누적 · 잔액 요약</div>' +
      '<table class="ap-sum-tbl" id="accPrintSummary"><tbody>' +
      sumRows.map(function (r) { return '<tr><th>' + r[0] + '</th><td>' + A.num(r[1]) + '원</td></tr>'; }).join('') +
      '<tr class="ap-balance"><th>현재 잔액 (이월 포함)</th><td>' + A.num(s.balance) + '원</td></tr>' +
      '</tbody></table></div>' +
      '<div class="ap-foot">※ 기준: ' + label + ' 수입·지출 내역과 ' + label + ' 말까지의 누적 현황입니다. 전월 이월 잔액은 이 달 이전 모든 기록의 수입 누적 − 지출 누적이며, 현재 잔액 = 전월 이월 잔액 + 당월 수지입니다. · 광양교회 청년회 동행부</div>';
  };

  A.view = function () { return C.ui.accView === 'dues' ? 'dues' : 'ledger'; };
  A.setView = function (v, noRender) {
    var next = v === 'dues' ? 'dues' : 'ledger';
    C.ui.accView = next;
    if (C.saveRoute) C.saveRoute();
    if (!noRender && C.$('app')) A.render(C.$('app'));
    else if (!noRender && C.app && C.app.render) C.app.render();
  };
  A.subtabSeg = function (view) {
    return '<div class="seg acc-seg">' +
      '<button type="button" class="seg-btn' + (view === 'ledger' ? ' active' : '') + '" data-accv="ledger" onclick="TG.accounting.setView(\'ledger\')">수입·지출 장부</button>' +
      '<button type="button" class="seg-btn' + (view === 'dues' ? ' active' : '') + '" data-accv="dues" onclick="TG.accounting.setView(\'dues\')">회비 납입 현황</button>' +
      '</div>';
  };

  A.render = function (root) {
    if (!root) return;
    var ym = A.ensureMonth();
    var view = A.view();
    if (view === 'dues') {
      root.innerHTML = '<div class="page acc-page" id="accPage" data-month="' + ym + '" data-accview="dues">' + A.subtabSeg(view) + A.renderDues() + '</div>';
      return;
    }
    var list = A.listMonth(ym);
    var s = A.summary(ym);
    var can = A.canEdit();
    var editing = A.isLedgerEditing();
    var me = C.auth.me();
    var label = A.monthLabel(ym);
    var today = C.today();
    root.innerHTML = '<div class="page acc-page" id="accPage" data-month="' + ym + '" data-accview="ledger" data-editmode="' + (editing ? '1' : '0') + '">' +
      A.subtabSeg(view) +
      '<div class="acc-screen">' +
        '<div class="card acc-head">' +
          '<div class="acc-month-nav">' +
            '<button type="button" class="btn ghost small acc-nav-btn" id="accPrev" onclick="TG.accounting.stepMonth(-1)" aria-label="이전 달">◀ 이전 달</button>' +
            '<div class="acc-month-mid">' +
              '<div class="acc-month-label" id="accLabel">' + label + '</div>' +
              '<input class="input acc-month-input" id="accMonth" type="month" value="' + ym + '" aria-label="기준 월 선택" onchange="TG.accounting.setMonth(this.value)">' +
            '</div>' +
            '<button type="button" class="btn ghost small acc-nav-btn" id="accNext" onclick="TG.accounting.stepMonth(1)" aria-label="다음 달">다음 달 ▶</button>' +
          '</div>' +
          '<div class="acc-toolbar">' +
            '<button type="button" class="btn ghost small acc-print-btn" id="accPrintBtn" onclick="TG.accounting.print()">📄 PDF 뽑기</button>' +
            '<button type="button" class="btn ghost small acc-excel-btn" id="acctExcelBtn" onclick="TG.accounting.exportExcel()">📊 엑셀</button>' +
            (can
              ? (editing
                ? '<button type="button" class="btn ghost small acc-edit-done" id="accEditDoneBtn" onclick="TG.accounting.endLedgerEdit()">✅ 완료(보기 모드)</button>' +
                  '<button type="button" class="btn primary small acc-add-btn acc-add-in" id="accAddIncome" onclick="TG.accounting.openForm(\'income\')">＋ 수입 추가</button>' +
                  '<button type="button" class="btn primary small acc-add-btn acc-add-ex" id="accAddExpense" onclick="TG.accounting.openForm(\'expense\')">＋ 지출 추가</button>'
                : '<button type="button" class="btn primary small acc-edit-btn" id="accEditBtn" onclick="TG.accounting.startLedgerEdit()">✏️ 수정</button>')
              : '<span class="muted small acc-readonly" id="accReadonly">🔒 열람 전용</span>') +
          '</div>' +
          (can && editing ? '<div class="acc-edit-hint" id="accEditHint">편집 모드입니다 · 내역을 누르면 수정 창이 열리고 각 줄의 ✏️·🗑 버튼으로 바로 수정·삭제할 수 있습니다. 완료 후 <b>✅ 완료(보기 모드)</b>를 누르세요.</div>' : (!can ? '' : '<div class="acc-view-hint muted small" id="accViewHint">보기 전용입니다 · 오너·관리자·임원이 <b>✏️ 수정</b>을 누르면 내역을 추가·수정·삭제할 수 있습니다</div>')) +
        '</div>' +
        '<div class="acc-ledger" id="accLedger">' +
          colHtml('income', list.income, s.monthIncome, editing) +
          colHtml('expense', list.expense, s.monthExpense, editing) +
        '</div>' +
        '<div class="card acc-summary" id="accSummary">' +
          '<div class="card-head"><div class="card-title">💰 ' + C.esc(label) + ' 정산 요약</div><span class="muted small">' + C.esc(C.fmtDay(today)) + ' 기준</span></div>' +
          '<div class="acc-sum-grid">' +
            '<div class="acc-sum-item"><div class="acc-sum-l">당월 수입 합계</div><div class="acc-sum-v acc-in" id="accMonthIncome">' + C.won(s.monthIncome) + '</div></div>' +
            '<div class="acc-sum-item"><div class="acc-sum-l">당월 지출 합계</div><div class="acc-sum-v acc-ex" id="accMonthExpense">' + C.won(s.monthExpense) + '</div></div>' +
            '<div class="acc-sum-item"><div class="acc-sum-l">당월 수지</div><div class="acc-sum-v' + (s.monthNet < 0 ? ' acc-ex' : (s.monthNet > 0 ? ' acc-in' : '')) + '" id="accMonthNet">' + C.won(s.monthNet) + '</div></div>' +
            '<div class="acc-sum-item"><div class="acc-sum-l">전월 이월 잔액</div><div class="acc-sum-v" id="accPrevCarry">' + C.won(s.prevCarry) + '</div></div>' +
            '<div class="acc-sum-item"><div class="acc-sum-l">누적 수입</div><div class="acc-sum-v acc-in" id="accCumIncome">' + C.won(s.cumIncome) + '</div></div>' +
            '<div class="acc-sum-item"><div class="acc-sum-l">누적 지출</div><div class="acc-sum-v acc-ex" id="accCumExpense">' + C.won(s.cumExpense) + '</div></div>' +
          '</div>' +
          '<div class="acc-balance"><div class="acc-balance-l">현재 잔액 (이월 포함)</div><div class="acc-balance-v" id="accBalance">' + C.won(s.balance) + '</div></div>' +
          '<div class="foot-note">전월 이월 잔액 = 이 달 이전 모든 기록의 수입 누적 − 지출 누적 · 누적 수입·지출 = 이 달 말까지 합계 · 현재 잔액 = 전월 이월 잔액 + 당월 수지</div>' +
        '</div>' +
      '</div>' +
      '<div class="acc-print-area" id="accPrintArea" data-scale="' + A.printScaleFor(Math.max(list.income.length, list.expense.length)) + '">' + A.printPageHtml(ym, list, s, me, A.printScaleFor(Math.max(list.income.length, list.expense.length))) + '</div>' +
      '</div>';
  };

  /* ---------------- 내역 보기 · 입력/수정/삭제 ---------------- */
  A.rowClick = function (id) {
    var e = (C.data.together_accounting || {})[id]; if (!e) return;
    if (A.canEdit() && A.isLedgerEditing()) { A.openForm(e.type === 'expense' ? 'expense' : 'income', id); return; }
    A.openView(id);
  };

  A.openView = function (id) {
    var e = (C.data.together_accounting || {})[id]; if (!e) return;
    var t = A.TYPE[e.type === 'expense' ? 'expense' : 'income'];
    var html = '<div class="acc-view">' +
      '<div class="kv"><span>구분</span><b>' + t.label + '</b></div>' +
      '<div class="kv"><span>날짜</span><b>' + C.fmtDay(e.date) + '</b></div>' +
      '<div class="kv"><span>내역</span><b>' + C.esc(e.title || '') + '</b></div>' +
      '<div class="kv"><span>금액</span><b>' + t.sign + C.won(e.amount) + '</b></div>' +
      (validYm(e.ledgerYm) && e.ledgerYm !== String(e.date || '').slice(0, 7) ? '<div class="kv"><span>장부</span><b>' + A.monthLabel(e.ledgerYm) + ' 장부</b></div>' : '') +
      (e.source === 'dues' ? '<div class="kv"><span>연동</span><b>회비 납입 현황 자동 수입' + (e.duesRef ? ' (' + C.esc(String(e.duesRef.paidYm || '')) + ' 반영)' : '') + '</b></div>' : '') +
      (e.memo ? '<div class="kv"><span>메모</span><b class="acc-view-memo">' + C.esc(e.memo) + '</b></div>' : '') +
      '<div class="kv"><span>작성</span><b>' + C.esc(e.authorName || '') + '</b></div>' +
      '</div>' +
      '<div class="modal-actions"><button type="button" class="btn ghost" onclick="TG.closeModal()">닫기</button></div>';
    C.modal('💰 ' + t.label + ' 내역', html);
  };

  A.openForm = function (type, id) {
    if (!A.canEdit()) { C.toast('수입·지출 작성·수정은 오너·관리자·임원만 할 수 있습니다.', 'info'); return; }
    var e = id ? (C.data.together_accounting || {})[id] : null;
    if (id && !e) return;
    var ty = e ? (e.type === 'expense' ? 'expense' : 'income') : (type === 'expense' ? 'expense' : 'income');
    var ym = A.ensureMonth();
    var defDate = e && C.isYmd(e.date) ? e.date : (ym === A.todayYm() ? C.today() : ym + '-01');
    A.form = {
      id: id || null, type: ty, ledgerYm: ym,
      ref: id ? ('accounting:' + id) : null,
      baseUpdatedAt: id && e ? Number(e.updatedAt || 0) : 0
    };
    var title = (id ? '✏️ ' : '➕ ') + (ty === 'expense' ? '지출' : '수입') + (id ? ' 수정' : ' 추가');
    var html = '' +
      '<div class="acc-form-type" role="group" aria-label="구분">' +
        '<button type="button" class="acc-type-btn acc-type-in' + (ty === 'income' ? ' on' : '') + '" id="accTypeIncome" data-acctype="income" onclick="TG.accounting.setFormType(\'income\')">수입</button>' +
        '<button type="button" class="acc-type-btn acc-type-ex' + (ty === 'expense' ? ' on' : '') + '" id="accTypeExpense" data-acctype="expense" onclick="TG.accounting.setFormType(\'expense\')">지출</button>' +
      '</div>' +
      '<div class="form-grid">' +
        '<label class="cfg-lab" for="accDate">날짜<input class="input" id="accDate" type="date" value="' + C.esc(defDate) + '"><span class="muted small acc-date-hint">다른 달 날짜도 ' + A.monthLabel(ym) + ' 장부에 그대로 기입돼요 · 날짜는 적은 그대로 표시됩니다</span></label>' +
        '<label class="cfg-lab" for="accAmount">금액 (원)<input class="input" id="accAmount" type="text" inputmode="numeric" placeholder="0" value="' + (e ? A.num(e.amount) : '') + '" oninput="TG.accounting.fmtAmountInput(this)"></label>' +
      '</div>' +
      '<label class="flabel" for="accTitle">내역명 <span class="acc-req">(필수)</span></label>' +
      '<input class="input" id="accTitle" type="text" maxlength="60" placeholder="' + (ty === 'expense' ? '예: 간식비 · 활동비' : '예: 주일 헌금 · 회비') + '" value="' + C.esc(e ? (e.title || '') : '') + '">' +
      '<label class="flabel" for="accMemo">메모 (선택)</label>' +
      '<textarea class="input textarea" id="accMemo" rows="3" placeholder="결제처·비고 등">' + C.esc(e ? (e.memo || '') : '') + '</textarea>' +
      '<div class="modal-actions acc-form-actions">' +
        (id ? '<button type="button" class="btn ghost small danger acc-del-btn" id="accDelBtn" onclick="TG.accounting.confirmDelete(\'' + C.esc(id) + '\')">🗑 삭제</button>' : '') +
        '<span class="acc-actions-spacer"></span>' +
        '<button type="button" class="btn ghost" id="accCancelBtn" onclick="' + (id ? 'TG.accounting.cancelEdit()' : 'TG.closeModal()') + '">취소</button>' +
        '<button type="button" class="btn primary" id="accSaveBtn" onclick="TG.accounting.saveForm()">' + (id ? '수정 완료' : '저장') + '</button>' +
      '</div>';
    C.modal(title, html, { onClose: function () { A._releaseFormLock(); A.form = null; } });
    if (id && C.editGuard) {
      A._formRef = A.form.ref; A._formBase = A.form.baseUpdatedAt;
      if (!C.editGuard.isHeld(A._formRef)) {
        C.editGuard.acquire(A._formRef, { baseUpdatedAt: A._formBase }).then(function (res) {
          if (!res || !res.ok) A._applyLockedForm(A._formRef, res && res.lock);
        });
      }
    } else { A._formRef = null; A._formBase = 0; }
  };
  A._formRef = null; A._formBase = 0;
  A._releaseFormLock = function () {
    if (A._formRef && C.editGuard) { try { C.editGuard.release(A._formRef); } catch (e) {} }
    A._formRef = null; A._formBase = 0;
  };
  A._applyLockedForm = function (ref, lock) {
    if (typeof document === 'undefined' || !document.querySelector) return;
    var box = document.querySelector('#modalRoot .modal-box'); if (!box) return;
    var body = box.querySelector('.modal-body');
    if (body && !C.$('egLockBanner')) {
      var b = document.createElement('div'); b.id = 'egLockBanner'; b.className = 'eg-lock-banner';
      b.textContent = C.editGuard.lockLabel(lock || { by: '다른 사용자' });
      body.insertBefore(b, body.firstChild);
    }
    Array.prototype.forEach.call(box.querySelectorAll('input, textarea, select, button'), function (el) {
      if (el.classList.contains('modal-x') || el.id === 'accCancelBtn') return;
      el.disabled = true;
    });
    var sb = C.$('accSaveBtn'); if (sb) sb.disabled = true;
  };
  A.cancelEdit = function () {
    A._releaseFormLock(); A.form = null;
    try { C.closeModal(); } catch (e) {}
    A.render(C.$('app'));
  };

  A.setFormType = function (type) {
    if (!A.form) return;
    A.form.type = type === 'expense' ? 'expense' : 'income';
    var bi = C.$('accTypeIncome'), be = C.$('accTypeExpense');
    if (bi) bi.classList.toggle('on', A.form.type === 'income');
    if (be) be.classList.toggle('on', A.form.type === 'expense');
    var tEl = C.$('accTitle');
    if (tEl) tEl.placeholder = A.form.type === 'expense' ? '예: 간식비 · 활동비' : '예: 주일 헌금 · 회비';
    var h = document.querySelector('.modal-head h3');
    if (h) h.textContent = (A.form.id ? '✏️ ' : '➕ ') + (A.form.type === 'expense' ? '지출' : '수입') + (A.form.id ? ' 수정' : ' 추가');
  };

  A.fmtAmountInput = function (el) {
    var digits = String(el.value || '').replace(/[^0-9]/g, '').replace(/^0+(?=\d)/, '').slice(0, 12);
    el.value = digits ? Number(digits).toLocaleString('ko-KR') : '';
  };

  A.saveForm = async function (force) {
    try {
      if (!A.form) return;
      if (!A.canEdit()) throw new Error('수입·지출 작성·수정은 오너·관리자·임원만 할 수 있습니다.');
      var me = C.auth.me(); if (!me) throw new Error('로그인이 필요합니다.');
      var type = A.form.type === 'expense' ? 'expense' : 'income';
      var date = C.val('accDate');
      var title = C.val('accTitle');
      var amount = Number(String(C.val('accAmount')).replace(/[^0-9]/g, ''));
      var memo = C.val('accMemo');
      if (!C.isYmd(date)) throw new Error('날짜를 선택하세요.');
      if (!title) throw new Error('내역명을 입력하세요.');
      if (!amount || amount <= 0) throw new Error('금액을 1원 이상 입력하세요.');
      if (amount > 999999999999) throw new Error('금액이 너무 큽니다.');
      var btn = C.$('accSaveBtn'); if (btn) btn.disabled = true;
      var id = A.form.id;
      var ledgerYm = validYm(A.form.ledgerYm) ? A.form.ledgerYm : A.ensureMonth();
      var monthNote = date.slice(0, 7) !== ledgerYm ? A.monthLabel(ledgerYm) + ' 장부에 ' : '';
      var refAc = id ? ('accounting:' + id) : null;
      var prevAc = id ? C.clone((C.data.together_accounting || {})[id] || null) : null;
      if (id && C.editGuard) {
        var baseAc = (A._formBase != null) ? A._formBase : Number((prevAc && prevAc.updatedAt) || 0);
        var lrAc = C.editGuard.isHeld(refAc) ? { ok: true } : await C.editGuard.acquire(refAc, { baseUpdatedAt: baseAc });
        if (!lrAc || !lrAc.ok) {
          A._applyLockedForm(refAc, lrAc && lrAc.lock);
          if (lrAc && lrAc.lock) C.toast(C.editGuard.lockLabel(lrAc.lock), 'info');
          else { if (!(lrAc && lrAc.code)) C.toast('수정 잠금을 얻지 못했습니다. 잠시 후 다시 시도해 주세요.', 'error'); if (btn) btn.disabled = false; }
          return;
        }
        if (!force) {
          var cfAc = await C.editGuard.checkConflict(refAc, baseAc);
          if (cfAc.conflict) {
            var choiceAc = await C.editGuard.promptConflict();
            if (choiceAc === 'cancel') { if (btn) btn.disabled = false; return; }
            if (choiceAc === 'reload') {
              A._releaseFormLock(); A.form = null;
              try { C.closeModal(); } catch (e0) {}
              try { await C.db.load(); } catch (e1) {}
              A.render(C.$('app')); C.toast('최신 내용을 불러왔습니다.', 'info'); return;
            }
            if (cfAc.remote) prevAc = C.clone(cfAc.remote);
          }
        }
        if (prevAc) await C.editGuard.saveBackup(refAc, prevAc, me);
      }
      var histTitle = (type === 'expense' ? '지출 ' : '수입 ') + title;
      if (id) {
        var acPatch = { type: type, date: date, ledgerYm: ledgerYm, title: title, amount: amount, memo: memo, updatedAt: Date.now() };
        await C.db.patch('together_accounting/' + id, acPatch);
        if (C.history) await C.history.log('accounting', id, 'update', histTitle, prevAc, Object.assign({}, prevAc || {}, acPatch));
        if (C.editGuard) { try { await C.editGuard.release(refAc); } catch (e2) {} A._formRef = null; }
        C.toast(monthNote + '수정되었습니다.', 'success');
      } else {
        var key = 'a' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
        var rec = {
          id: key, type: type, date: date, ledgerYm: ledgerYm, title: title, amount: amount, memo: memo,
          authorKey: me.key, authorName: me.name || me.id || '', createdAt: Date.now(), updatedAt: Date.now()
        };
        await C.db.set('together_accounting/' + key, rec);
        if (C.history) await C.history.log('accounting', key, 'create', histTitle, null, rec);
        C.toast(monthNote + (type === 'expense' ? '지출이 저장되었습니다.' : '수입이 저장되었습니다.'), 'success');
      }
      A.state.month = ledgerYm;
      if (C.saveRoute) C.saveRoute();
      A.form = null;
      C.closeModal();
      A.render(C.$('app'));
    } catch (e) {
      if (!e.code) C.toast(e.message || '오류', 'error');
      var b = C.$('accSaveBtn'); if (b) b.disabled = false;
    }
  };

  A.confirmDelete = function (id) {
    if (!A.canEdit()) { C.toast('수입·지출 삭제는 오너·관리자·임원만 할 수 있습니다.', 'info'); return; }
    var e = (C.data.together_accounting || {})[id]; if (!e) return;
    C.confirmBox('「' + (e.title || '내역') + '」 ' + C.won(e.amount) + '을(를) 삭제할까요? 삭제하면 되돌릴 수 없습니다.', async function () {
      try {
        await C.db.del('together_accounting/' + id);
        if (C.history) await C.history.log('accounting', id, 'delete', (e.type === 'expense' ? '지출 ' : '수입 ') + (e.title || ''), e, null);
        if (A.form && A.form.id === id) { A.form = null; C.closeModal(); }
        C.toast('삭제되었습니다.');
        A.render(C.$('app'));
      } catch (err) {}
    });
  };

  /* ---------------- 엑셀(XLS) 추출 — PDF와 동일한 2단 표 형식의 HTML 기반 .xls (UTF-8) ---------------- */
  A.xlsName = function (ym) {
    if (!validYm(ym)) ym = A.ensureMonth();
    return '동행부_회계장부_' + ym + '.xls';
  };
  function xlsDate(d) { return String(d || '').slice(5).replace('-', '/'); } /* PDF와 동일한 MM/DD (예: 12/05) */
  /* 2단 좌우(수입|지출) 표 + 요약표 HTML. PDF A4 가로 인쇄 레이아웃과 동일 — .xls */
  A.xls = function (ym) {
    if (!validYm(ym)) ym = A.ensureMonth();
    var list = A.listMonth(ym), s = A.summary(ym), label = A.monthLabel(ym);
    var me = C.auth.me();
    var wrName = me ? (me.name || me.id || '') : '';
    var outDate = C.today().replace(/-/g, '.');
    var n = Math.max(list.income.length, list.expense.length);
    var rows = '';
    for (var i = 0; i < n; i++) {
      var inc = list.income[i], exp = list.expense[i];
      rows += '<tr>' +
        '<td class="x-date">' + (inc ? xlsDate(inc.date) : '') + '</td>' +
        '<td class="x-title">' + (inc ? C.esc(A.printTitleOf(inc)) : '') + '</td>' +
        '<td class="x-amt">' + (inc ? A.num(inc.amount) : '') + '</td>' +
        '<td class="x-memo">' + (inc ? C.esc(A.printMemoOf(inc)) : '') + '</td>' +
        '<td class="x-date">' + (exp ? xlsDate(exp.date) : '') + '</td>' +
        '<td class="x-title">' + (exp ? C.esc(A.printTitleOf(exp)) : '') + '</td>' +
        '<td class="x-amt">' + (exp ? A.num(exp.amount) : '') + '</td>' +
        '<td class="x-memo">' + (exp ? C.esc(A.printMemoOf(exp)) : '') + '</td>' +
        '</tr>';
    }
    if (!n) rows = '<tr><td class="x-none" colspan="4">내역 없음</td><td class="x-none" colspan="4">내역 없음</td></tr>';
    var sumRows = [
      ['전월 이월 잔액', s.prevCarry],
      ['당월 수입 합계', s.monthIncome],
      ['당월 지출 합계', s.monthExpense],
      ['당월 수지 (수입 − 지출)', s.monthNet],
      ['누적 수입', s.cumIncome],
      ['누적 지출', s.cumExpense]
    ];
    /* 하단 요약표: 장부와 같은 8열 전체 폭 — 라벨 4열(colspan=4) | 금액 4열(colspan=4) */
    var sumHtml = sumRows.map(function (r) {
      return '<tr><th class="x-sum-l" colspan="4">' + r[0] + '</th><td class="x-sum-v" colspan="4">' + A.num(r[1]) + '</td></tr>';
    }).join('') +
      '<tr class="x-balance"><th class="x-sum-l" colspan="4">현재 잔액 (이월 포함)</th><td class="x-sum-v" colspan="4">' + A.num(s.balance) + '</td></tr>';
    var style = '' +
      'body{font-family:"Malgun Gothic","맑은 고딕",sans-serif;font-size:11pt;color:#111;}' +
      'table.xls-tbl,table.xls-sum{border-collapse:collapse;width:100%;}' +
      '.xls-tbl td,.xls-tbl th,.xls-sum td,.xls-sum th{border:1px solid #999;padding:4px 6px;vertical-align:middle;}' +
      '.x-doc-title{font-size:16pt;font-weight:bold;text-align:center;border:none;padding:6px 0 2px;}' +
      '.x-meta{border:none;text-align:right;font-size:9pt;color:#333;padding:0 0 8px;}' +
      '.x-income{background:#dcfce7;color:#166534;font-size:12pt;text-align:center;}' +
      '.x-expense{background:#fee2e2;color:#991b1b;font-size:12pt;text-align:center;}' +
      '.x-sub th{background:#f1f5f9;font-weight:bold;text-align:center;font-size:9.5pt;}' +
      '.x-date{width:48px;text-align:center;white-space:nowrap;}' +
      '.x-title{width:230px;}' +
      '.x-amt{width:90px;text-align:right;white-space:nowrap;}' +
      '.x-memo{width:120px;font-size:8.5pt;color:#555;}' +
      '.x-none{text-align:center;color:#666;}' +
      '.x-total th{background:#f8fafc;font-weight:bold;text-align:center;}' +
      '.x-doc-sub{font-size:12pt;font-weight:bold;padding:10px 0 4px;border:none;}' +
      '.x-sum-l{background:#f3f4f6;font-weight:bold;text-align:left;}' +
      '.x-sum-v{text-align:right;font-weight:bold;}' +
      '.x-balance th,.x-balance td{background:#e5e7eb;font-weight:bold;font-size:12pt;}' +
      '@page{size:A4 landscape;margin:8mm 10mm;}';
    var xlsCols = '<colgroup><col style="width:48px"><col style="width:230px"><col style="width:90px"><col style="width:120px"><col style="width:48px"><col style="width:230px"><col style="width:90px"><col style="width:120px"></colgroup>';
    var pageSetup = '<!--[if gte mso 9]><xml><x:ExcelWorkbook><x:ExcelWorksheets><x:ExcelWorksheet><x:Name>회계장부</x:Name>' +
      '<x:WorksheetOptions><x:PageSetup><x:Layout x:Orientation="Landscape"/><x:PageMargins x:Bottom="0.3" x:Left="0.3" x:Right="0.3" x:Top="0.3"/></x:PageSetup>' +
      '<x:Print><x:ValidPrinterInfo/><x:PaperSizeIndex>9</x:PaperSizeIndex><x:FitWidth>1</x:FitWidth><x:FitHeight>1</x:FitHeight></x:Print>' +
      '<x:FitToPage/><x:DisplayGridlines/></x:WorksheetOptions></x:ExcelWorksheet></x:ExcelWorksheets></x:ExcelWorkbook></xml><![endif]-->';
    return '\uFEFF<!DOCTYPE html><html lang="ko" xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel" xmlns="http://www.w3.org/TR/REC-html40"><head>' +
      '<meta charset="utf-8"><meta http-equiv="Content-Type" content="application/vnd.ms-excel; charset=utf-8">' +
      '<title>광양교회 청년회 동행부 회계장부 · ' + C.esc(label) + '</title>' +
      pageSetup +
      '<style>' + style + '</style></head><body>' +
      '<table class="xls-tbl" id="xlsLedger">' +
      xlsCols +
      '<tr><td class="x-doc-title" colspan="8">광양교회 청년회 동행부 회계장부 · ' + C.esc(label) + '</td></tr>' +
      '<tr><td class="x-meta" colspan="8">출력일: ' + outDate + ' · 작성자: ' + C.esc(wrName) + ' · 단위: 원</td></tr>' +
      '<tr class="x-head"><th class="x-income" colspan="4">수입</th><th class="x-expense" colspan="4">지출</th></tr>' +
      '<tr class="x-sub"><th>날짜</th><th>내역</th><th>금액</th><th>비고</th><th>날짜</th><th>내역</th><th>금액</th><th>비고</th></tr>' +
      rows +
      '<tr class="x-total"><th colspan="2">당월 수입 합계</th><td class="x-amt">' + A.num(s.monthIncome) + '</td><td></td>' +
      '<th colspan="2">당월 지출 합계</th><td class="x-amt">' + A.num(s.monthExpense) + '</td><td></td></tr>' +
      '</table><br>' +
      '<table class="xls-sum" id="xlsSummary">' +
      xlsCols +
      '<tr><td class="x-doc-sub" colspan="8">이월 · 누적 · 잔액 요약</td></tr>' +
      '<tr class="x-sub"><th colspan="4">구분</th><th colspan="4">금액</th></tr>' +
      sumHtml +
      '</table></body></html>';
  };
  A.exportExcel = function () {
    var ym = A.ensureMonth();
    var html = A.xls(ym);
    var name = A.xlsName(ym);
    try {
      var blob = new Blob([html], { type: 'application/vnd.ms-excel;charset=utf-8' });
      var U = window.URL || window.webkitURL;
      var url = U.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url; a.download = name; a.style.display = 'none';
      (document.body || document.documentElement).appendChild(a);
      a.click();
      if (a.parentNode) a.parentNode.removeChild(a);
      setTimeout(function () { try { U.revokeObjectURL(url); } catch (e) {} }, 2000);
      A.lastExport = { name: name, xls: html, mime: 'application/vnd.ms-excel;charset=utf-8', ym: ym };
      C.toast(A.monthLabel(ym) + ' 회계장부 엑셀(XLS)을 저장했어요.', 'success');
      return true;
    } catch (e) {
      C.toast('엑셀 저장을 준비하지 못했습니다.', 'error');
      return false;
    }
  };

  /* ---------------- PDF 미리보기(가로 A4) + 1페이지 자동 맞춤 인쇄 ---------------- */
  A.PRINT_W = 1047; A.PRINT_H = 733; /* A4 가로(297×210mm) − 여백(좌우 10mm·상하 8mm) @96dpi */
  A.printScaleFor = function (n) {
    var est = 312 + Math.max(0, Number(n) || 0) * 19 + 24; /* 헤더·요약·여백 + 행 높이 */
    if (est <= A.PRINT_H) return 1;
    return Math.max(0.3, Math.round((A.PRINT_H / est) * 1000) / 1000);
  };
  A.printInnerHtml = function (scale, html) {
    var ps = Number(scale) > 0 ? Math.min(1, Number(scale)) : 1;
    return '<div class="ap-inner" style="width:calc(100% / ' + ps + ');transform:scale(' + ps + ');transform-origin:top left">' + html + '</div>';
  };
  A.printPageHtml = function (ym, list, s, me, scale) {
    return A.printInnerHtml(scale, A.printHtml(ym, list, s, me));
  };
  /* PDF 버튼 → 즉시 인쇄가 아니라 가로 A4 미리보기 모달을 먼저 연다 */
  A.print = function () { A.openPdfPreview(); };
  A.doPrint = function () {
    try { C.toast('인쇄 창이 열리면 "PDF로 저장"을 선택하세요.', 'info'); } catch (e) {}
    try { window.print(); } catch (e) {}
  };
  A.preview = null;
  A.openPdfPreview = function () {
    var ym = A.ensureMonth();
    var list = A.listMonth(ym), s = A.summary(ym), me = C.auth.me();
    var n = Math.max(list.income.length, list.expense.length);
    A.preview = { ym: ym, rotated: false, scale: A.printScaleFor(n) };
    var html = A.printPageHtml(ym, list, s, me, A.preview.scale);
    var body = '<div class="apv-wrap" id="accPdfPreview">' +
      '<div class="apv-bar">' +
        '<button type="button" class="btn ghost small" id="accPdfRotateBtn" onclick="TG.accounting.togglePdfRotate()">↻ 가로 회전 보기</button>' +
        '<button type="button" class="btn primary small" id="accPdfPrintBtn" onclick="TG.accounting.doPrint()">🖨️ 인쇄 / PDF 저장</button>' +
        '<button type="button" class="btn ghost small" id="accPdfCloseBtn" onclick="TG.closeModal()">✕ 닫기</button>' +
      '</div>' +
      '<div class="apv-stage" id="accPdfStage">' +
        '<div class="apv-paper" id="accPdfPaper" data-ratio="297:210"><div class="apv-zoom">' + html + '</div></div>' +
      '</div>' +
      '<div class="foot-note apv-note">A4 가로(297×210mm) 미리보기 · 내역이 많으면 자동으로 1페이지에 맞춰 축소됩니다 · 인쇄 창에서 "PDF로 저장"을 선택하세요</div>' +
    '</div>';
    C.modal('📄 회계장부 PDF 미리보기', body, { wide: true, onClose: function () { A.preview = null; } });
    A.fitPdfPaper();
    A.pdfPreviewLayout();
    try { setTimeout(function () { A.pdfPreviewLayout(); }, 60); } catch (e) {}
  };
  /* 미리보기·인쇄 공통: 실제 내용 높이를 재어 A4 가로 1페이지에 맞는 scale 확정 */
  A.fitPdfPaper = function () {
    if (!A.preview) return 1;
    var paper = C.$('accPdfPaper');
    var W = A.PRINT_W, H = A.PRINT_H;
    var list = A.listMonth(A.preview.ym);
    var s = A.printScaleFor(Math.max(list.income.length, list.expense.length));
    if (paper) {
      var zoom = paper.querySelector('.apv-zoom');
      var inner = paper.querySelector('.ap-inner');
      if (zoom && inner && zoom.clientHeight) {
        for (var i = 0; i < 3; i++) {
          inner.style.width = Math.round(W / s) + 'px';
          inner.style.transform = 'scale(' + s + ')';
          var h = inner.scrollHeight;
          if (!h || h <= H) break;
          var ns = Math.max(0.3, Math.min(1, H / h));
          if (Math.abs(ns - s) < 0.01) { s = ns; break; }
          s = ns;
        }
        inner.style.width = Math.round(W / s) + 'px';
        inner.style.transform = 'scale(' + s + ')';
      }
    }
    A.preview.scale = s;
    var pa = C.$('accPrintArea');
    if (pa) { pa.innerHTML = A.printPageHtml(A.preview.ym, list, A.summary(A.preview.ym), C.auth.me(), s); pa.setAttribute('data-scale', String(s)); }
    return s;
  };
  A.pdfPreviewLayout = function () {
    var st = C.$('accPdfStage'), paper = C.$('accPdfPaper'); if (!st || !paper) return;
    var W = st.clientWidth || 320;
    var rot = !!(A.preview && A.preview.rotated);
    var s, stageH;
    if (!rot) {
      s = W / 1123; stageH = Math.max(40, Math.ceil(794 * s));
    } else {
      var vh = 700; try { vh = window.innerHeight || 700; } catch (e) { vh = 700; }
      var availH = Math.max(220, Math.min(Math.round(vh * 0.55), 620));
      s = Math.min(W / 794, availH / 1123);
      stageH = Math.max(120, Math.ceil(1123 * s));
    }
    st.style.height = stageH + 'px';
    paper.style.left = (W / 2 - 1123 / 2) + 'px';
    paper.style.top = (stageH / 2 - 794 / 2) + 'px';
    paper.style.transform = (rot ? 'rotate(90deg) ' : '') + 'scale(' + s + ')';
    paper.setAttribute('data-scale', String(Math.round(s * 1000) / 1000));
    var wrap = C.$('accPdfPreview'); if (wrap) wrap.classList.toggle('rotated', rot);
    var btn = C.$('accPdfRotateBtn'); if (btn) btn.textContent = rot ? '↺ 원래대로 보기' : '↻ 가로 회전 보기';
  };
  A.togglePdfRotate = function () {
    if (!A.preview) return;
    A.preview.rotated = !A.preview.rotated;
    A.pdfPreviewLayout();
  };

  /* ========================================================================
     회비 납입 현황 (1223-13) — together_accounting/duesConfig · duesPaid
     duesPaid/<year>/<memberId>/<month> = { paid:true, paidYm:'YYYY-MM', amount, type, paidAt }
     month = 1~12월 해당 회비 월 · paidYm = 수입으로 잡히는 입금 반영 월
     ======================================================================== */
  A.DUES_DEFAULTS = { worker: 10000, nonworker: 5000 };
  A.duesConfig = function () {
    var raw = (C.data.together_accounting || {}).duesConfig || {};
    var w = Number(raw.worker), n = Number(raw.nonworker);
    var hasW = raw.worker !== undefined && raw.worker !== null && raw.worker !== '';
    var hasN = raw.nonworker !== undefined && raw.nonworker !== null && raw.nonworker !== '';
    return {
      worker: (hasW && isFinite(w) && w >= 0) ? Math.round(w) : A.DUES_DEFAULTS.worker,
      nonworker: (hasN && isFinite(n) && n >= 0) ? Math.round(n) : A.DUES_DEFAULTS.nonworker
    };
  };
  A.duesTypeAt = function (member, year, month) {
    var att = C.attendance;
    if (att && att.duesTypeAt) return att.duesTypeAt(member, year, month);
    return (member && member.duesType === 'nonworker') ? 'nonworker' : 'worker';
  };
  A.duesTypeLabel = function (t) { return t === 'nonworker' ? '대학생' : '청년'; };
  /* 1223-15: 회비 납입 현황 이름 옆 배지는 짧게 — 1225-77 표시명 청년/대학생에 맞춰 청/대, 전체 이름은 title·aria-label에 유지 */
  A.duesTypeShort = function (t) { return t === 'nonworker' ? '대' : '청'; };
  A.duesRateAt = function (member, year, month, config) {
    var cfg = config || A.duesConfig();
    var type = A.duesTypeAt(member, year, month);
    return Number(cfg[type]) || 0;
  };
  A.duesPaidRoot = function () { return (C.data.together_accounting || {}).duesPaid || {}; };
  A.duesRec = function (year, memberId, month) {
    var y = A.duesPaidRoot()[String(year)] || {};
    var mm = y[memberId] || {};
    var rec = mm[String(month)];
    return (rec && typeof rec === 'object') ? rec : null;
  };
  A.isDuesPaid = function (year, memberId, month) {
    var r = A.duesRec(year, memberId, month);
    return !!(r && r.paid);
  };
  A.duesMonthsOf = function (year, memberId, paidYm) {
    var out = [];
    for (var m = 1; m <= 12; m++) {
      var r = A.duesRec(year, memberId, m);
      if (!r || !r.paid) continue;
      if (paidYm !== undefined && paidYm !== null && String(r.paidYm || '') !== String(paidYm)) continue;
      out.push(m);
    }
    return out;
  };
  /* [1,2,3,4] → "1-4월" · [1,3,5] → "1, 3, 5월" · [1,2,4,5,6] → "1-2, 4-6월" · [3] → "3월" */
  A.formatMonthsRange = function (months) {
    var arr = [];
    (months || []).forEach(function (m) { m = Number(m); if (m >= 1 && m <= 12 && m === Math.floor(m) && arr.indexOf(m) < 0) arr.push(m); });
    arr.sort(function (a, b) { return a - b; });
    if (!arr.length) return '';
    var parts = [], start = arr[0], prev = arr[0];
    for (var i = 1; i < arr.length; i++) {
      if (arr[i] === prev + 1) { prev = arr[i]; continue; }
      parts.push(start === prev ? String(start) : (start + '-' + prev));
      start = prev = arr[i];
    }
    parts.push(start === prev ? String(start) : (start + '-' + prev));
    return parts.join(', ') + '월';
  };
  A.duesMembers = function () {
    var att = C.attendance, seen = {}, out = [];
    if (!att) return out;
    att.members(false).forEach(function (m) { if (!seen[m.id]) { seen[m.id] = 1; out.push(m); } });
    att.longAbsentMembers().forEach(function (m) { if (!seen[m.id]) { seen[m.id] = 1; out.push(Object.assign({ active: m.active !== false }, m)); } });
    out.sort(att.compareOrder);
    return out;
  };
  A.duesYear = function () {
    if (!A.state.duesYear) A.state.duesYear = Number(C.today().slice(0, 4));
    return A.state.duesYear;
  };
  A.setDuesYear = function (y) {
    y = Number(y);
    if (!isFinite(y) || y < 2000 || y > 2100) return;
    A.state.duesYear = y;
    A.duesEdit = null;
    if (C.saveRoute) C.saveRoute();
    A.render(C.$('app'));
  };
  A.stepDuesYear = function (n) { A.setDuesYear(A.duesYear() + (Number(n) || 0)); };
  A.duesDraftOn = function (memberId, month) {
    if (!A.duesEdit || !A.duesEdit.draft[memberId]) return false;
    return !!A.duesEdit.draft[memberId][String(month)];
  };
  A.startDuesEdit = function () {
    if (!A.canEdit()) { C.toast('회비 납입 수정은 오너·관리자·임원만 할 수 있습니다.', 'info'); return; }
    var year = A.duesYear();
    var draft = {}, orig = {};
    A.duesMembers().forEach(function (m) {
      draft[m.id] = {}; orig[m.id] = {};
      for (var mo = 1; mo <= 12; mo++) {
        var r = A.duesRec(year, m.id, mo);
        var on = !!(r && r.paid);
        draft[m.id][String(mo)] = on;
        if (on) orig[m.id][String(mo)] = C.clone(r);
      }
    });
    A.duesEdit = { year: year, draft: draft, orig: orig, paidYm: validYm(A.state.month) ? A.state.month : A.todayYm() };
    A.render(C.$('app'));
  };
  A.cancelDuesEdit = function () {
    A.duesEdit = null;
    A.render(C.$('app'));
  };
  A.setDuesPaidYm = function (v) {
    if (!A.duesEdit) return;
    if (validYm(v)) A.duesEdit.paidYm = v;
  };
  A.toggleDuesCell = function (memberId, month) {
    if (!A.duesEdit || !A.canEdit()) return;
    month = Number(month);
    if (!(month >= 1 && month <= 12)) return;
    var mid = String(memberId), k = String(month);
    if (!A.duesEdit.draft[mid]) A.duesEdit.draft[mid] = {};
    var next = !A.duesEdit.draft[mid][k];
    A.duesEdit.draft[mid][k] = next;
    var btn = C.$('duesCell_' + mid + '_' + month);
    if (btn) {
      btn.classList.toggle('on', next);
      btn.setAttribute('data-on', next ? '1' : '0');
      btn.setAttribute('aria-pressed', next ? 'true' : 'false');
      btn.textContent = next ? '✓' : '';
    }
  };
  /* 자동 회비 수입 생성/갱신/삭제 — (year, memberId, paidYm) 조합당 1개
     1225-62: 저장 속도 개선 — 변경분(set·del·patch)을 전부 모아 평탄 multi-path PATCH 1방으로 보낸다.
     · together_accounting 기준 평탄 키: '<id>/<field>' (값) · '<id>' = null (삭제)
     · affected 밖의 source:'dues' 레코드까지 전부 스캔해, duesRef(year·memberId·paidYm)와 매칭되는
       duesPaid 체크가 0건인 고아 레코드도 자동 삭제한다. */
  A.syncDuesIncome = async function (year, affected, cfg, me) {
    var col = C.data.together_accounting || {};
    var duesEntries = [];
    for (var id in col) {
      if (!Object.prototype.hasOwnProperty.call(col, id)) continue;
      var e = col[id];
      if (e && typeof e === 'object' && !Array.isArray(e) && e.source === 'dues') duesEntries.push({ id: id, entry: e });
    }
    var flat = {};
    var keep = {};
    var now = Date.now();
    var mids = Object.keys(affected || {});
    for (var mi = 0; mi < mids.length; mi++) {
      var mid = mids[mi];
      var yms = Object.keys(affected[mid] || {});
      var member = (C.data.together_members || {})[mid] || { name: '' };
      var disp = (C.attendance && C.attendance.displayName) ? C.attendance.displayName(member) : (member.name || '');
      if (!disp) disp = member.name || mid;
      for (var yi = 0; yi < yms.length; yi++) {
        var paidYm = yms[yi];
        if (!validYm(paidYm)) continue;
        var months = A.duesMonthsOf(year, mid, paidYm);
        var found = null;
        for (var j = 0; j < duesEntries.length; j++) {
          var ref = duesEntries[j].entry.duesRef || {};
          if (String(ref.year) === String(year) && String(ref.memberId) === String(mid) && String(ref.paidYm) === String(paidYm)) { found = duesEntries[j]; break; }
        }
        if (!months.length) {
          if (found) flat[found.id] = null;
          continue;
        }
        var amount = 0;
        months.forEach(function (mo) { amount += A.duesRateAt(member, year, mo, cfg); });
        var title = disp + ' ' + A.formatMonthsRange(months) + ' 회비 납입';
        var date = paidYm + '-01';
        var dueRef = { year: String(year), memberId: mid, paidYm: paidYm };
        if (found) {
          flat[found.id + '/type'] = 'income';
          flat[found.id + '/date'] = date;
          flat[found.id + '/ledgerYm'] = paidYm;
          flat[found.id + '/title'] = title;
          flat[found.id + '/amount'] = amount;
          flat[found.id + '/memo'] = '회비 납입 현황 자동 연동';
          flat[found.id + '/source'] = 'dues';
          flat[found.id + '/duesRef'] = dueRef;
          flat[found.id + '/updatedAt'] = now;
          keep[found.id] = 1;
        } else {
          var key = 'a' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
          var rec = {
            id: key, type: 'income', date: date, ledgerYm: paidYm, title: title, amount: amount, memo: '회비 납입 현황 자동 연동',
            authorKey: (me && me.key) || '', authorName: (me && (me.name || me.id)) || '',
            source: 'dues', duesRef: dueRef, createdAt: now, updatedAt: now
          };
          Object.keys(rec).forEach(function (k) { flat[key + '/' + k] = rec[k]; });
          duesEntries.push({ id: key, entry: rec });
          keep[key] = 1;
        }
      }
    }
    /* 고아 정리 — affected 와 무관하게 source:'dues' 전체를 스캔: 매칭되는 duesPaid 체크가 0건이면 삭제 */
    for (var di = 0; di < duesEntries.length; di++) {
      var de = duesEntries[di];
      if (keep[de.id]) continue;
      if (Object.prototype.hasOwnProperty.call(flat, de.id) && flat[de.id] === null) continue;
      var dr = de.entry.duesRef || {};
      var orphan = true;
      if (dr.year && dr.memberId && validYm(dr.paidYm)) orphan = A.duesMonthsOf(dr.year, dr.memberId, dr.paidYm).length === 0;
      if (orphan) flat[de.id] = null;
    }
    if (Object.keys(flat).length) await C.db.patch('together_accounting', flat);
  };
  A.saveDuesEdit = async function () {
    if (!A.canEdit()) { C.toast('회비 납입 수정은 오너·관리자·임원만 할 수 있습니다.', 'info'); return; }
    if (!A.duesEdit) return;
    var ed = A.duesEdit;
    var year = ed.year;
    var paidYm = validYm(ed.paidYm) ? ed.paidYm : A.todayYm();
    var me = C.auth.me() || {};
    var cfg = A.duesConfig();
    var members = A.duesMembers();
    var now = Date.now();
    var added = 0, removed = 0;
    var affected = {};
    /* 1225-62: 체크 변경 칸을 전부 모아 duesPaid/<year> 평탄 multi-path PATCH 1방으로 저장 (추가는 값 · 취소는 null) */
    var duesPatch = {};
    members.forEach(function (m) {
      var mid = m.id;
      for (var mo = 1; mo <= 12; mo++) {
        var k = String(mo);
        var was = !!(ed.orig[mid] && ed.orig[mid][k]);
        var nowOn = !!(ed.draft[mid] && ed.draft[mid][k]);
        if (!was && nowOn) {
          var type = A.duesTypeAt(m, year, mo);
          var amount = Number(cfg[type]) || 0;
          duesPatch[mid + '/' + mo] = { paid: true, paidYm: paidYm, amount: amount, type: type, paidAt: now };
          added++;
          if (!affected[mid]) affected[mid] = {};
          affected[mid][paidYm] = true;
        } else if (was && !nowOn) {
          var oldRec = (ed.orig[mid] && ed.orig[mid][k]) || {};
          duesPatch[mid + '/' + mo] = null;
          removed++;
          var oldYm = oldRec.paidYm ? String(oldRec.paidYm) : '';
          if (oldYm) { if (!affected[mid]) affected[mid] = {}; affected[mid][oldYm] = true; }
        }
      }
    });
    if (!Object.keys(duesPatch).length) { C.toast('변경된 체크가 없습니다.', 'info'); A.duesEdit = null; A.render(C.$('app')); return; }
    var saveBtn = C.$('duesSaveBtn'); if (saveBtn) saveBtn.disabled = true;
    try {
      await C.db.patch('together_accounting/duesPaid/' + year, duesPatch);
      await A.syncDuesIncome(year, affected, cfg, me);
      A.state.month = paidYm;
      if (C.saveRoute) C.saveRoute();
      A.duesEdit = null;
      C.toast('회비 납입 현황을 저장했습니다. (' + added + '개월 추가' + (removed ? ' · ' + removed + '개월 취소' : '') + ')', 'success');
      A.render(C.$('app'));
    } catch (e) {
      if (!e.code) C.toast(e.message || '오류', 'error');
      if (saveBtn) saveBtn.disabled = false;
    }
  };
  A.openDuesConfig = function () {
    if (!A.canEdit()) { C.toast('회비 단가 설정은 오너·관리자·임원만 할 수 있습니다.', 'info'); return; }
    var cfg = A.duesConfig();
    var html = '<div class="form-grid">' +
      '<label class="cfg-lab">청년 월 회비 (원)<input class="input" id="duesCfgWorker" type="text" inputmode="numeric" value="' + A.num(cfg.worker) + '" oninput="TG.accounting.fmtAmountInput(this)"></label>' +
      '<label class="cfg-lab">대학생 월 회비 (원)<input class="input" id="duesCfgNonworker" type="text" inputmode="numeric" value="' + A.num(cfg.nonworker) + '" oninput="TG.accounting.fmtAmountInput(this)"></label>' +
      '</div>' +
      '<div class="foot-note">기본값: 청년 10,000원 · 대학생 5,000원 · 변경한 단가는 이후 회비 계산·자동 수입 금액에 바로 적용됩니다.</div>' +
      '<div class="modal-actions"><button type="button" class="btn ghost" onclick="TG.closeModal()">취소</button><button type="button" class="btn primary" id="duesCfgSaveBtn" onclick="TG.accounting.saveDuesConfig()">저장</button></div>';
    C.modal('💛 회비 단가 설정', html);
  };
  A.saveDuesConfig = async function () {
    try {
      if (!A.canEdit()) throw new Error('회비 단가 설정은 오너·관리자·임원만 할 수 있습니다.');
      var ws = String(C.val('duesCfgWorker')).replace(/[^0-9]/g, '');
      var ns = String(C.val('duesCfgNonworker')).replace(/[^0-9]/g, '');
      if (ws === '' || ns === '') throw new Error('월 회비 단가를 입력하세요.');
      var w = Number(ws), n = Number(ns);
      if (!isFinite(w) || !isFinite(n)) throw new Error('월 회비 단가를 입력하세요.');
      if (w > 99999999 || n > 99999999) throw new Error('금액이 너무 큽니다.');
      var me = C.auth.me() || {};
      await C.db.set('together_accounting/duesConfig', { worker: Math.round(w), nonworker: Math.round(n), updatedAt: Date.now(), by: me.key || '' });
      C.toast('회비 단가를 저장했습니다. (청년 ' + C.won(w) + ' · 대학생 ' + C.won(n) + ')', 'success');
      C.closeModal();
      A.render(C.$('app'));
    } catch (e) { if (!e.code) C.toast(e.message || '오류', 'error'); }
  };

  A.renderDues = function () {
    var year = A.duesYear();
    var can = A.canEdit();
    var cfg = A.duesConfig();
    if (A.duesEdit && A.duesEdit.year !== year) A.duesEdit = null;
    var editing = !!A.duesEdit && can;
    var allMembers = A.duesMembers();
    /* 1223-15: 장기결석자는 회비 납입 현황 표에서 숨김 — 해제하면 다시 자동으로 표시(과거 납입·자동 수입 데이터는 보존) */
    var members = allMembers.filter(function (m) { return !(C.attendance && C.attendance.isLongAbsent && C.attendance.isLongAbsent(m)); });
    var hiddenLa = allMembers.length - members.length;
    var head = '<div class="card dues-head">' +
      '<div class="card-head"><div><div class="card-title">💛 회비 납입 현황</div><div class="card-sub">부서원별 1~12월 납입 체크 · 체크한 달은 입금 반영 월의 수입으로 자동 반영됩니다</div></div></div>' +
      /* 1223-18: 1줄 = ◀ 연도 ▶ + ✏️ 수정(편집 중 ✅ 완료) */
      '<div class="dues-year-row" id="duesYearRow">' +
        '<div class="dues-year-nav">' +
          '<button type="button" class="btn ghost small" id="duesPrevYear" aria-label="이전 해" onclick="TG.accounting.stepDuesYear(-1)">◀</button>' +
          '<div class="dues-year-label" id="duesYearLabel">' + year + '년</div>' +
          '<button type="button" class="btn ghost small" id="duesNextYear" aria-label="다음 해" onclick="TG.accounting.stepDuesYear(1)">▶</button>' +
        '</div>' +
        (editing
          ? '<button type="button" class="btn primary small dues-top-act" id="duesSaveBtn" onclick="TG.accounting.saveDuesEdit()">✅ 완료</button>'
          : (can
            ? '<button type="button" class="btn primary small dues-top-act" id="duesEditBtn" onclick="TG.accounting.startDuesEdit()">✏️ 수정</button>'
            : '<span class="muted small" id="duesReadonly">🔒 열람 전용</span>')) +
      '</div>' +
      (editing
        ? '<div class="dues-actions">' +
            '<label class="dues-paidym-lab" for="duesPaidYm">입금 반영 월<input class="input sm" id="duesPaidYm" type="month" value="' + C.esc(A.duesEdit.paidYm) + '" onchange="TG.accounting.setDuesPaidYm(this.value)"></label>' +
            '<button type="button" class="btn ghost small" id="duesCancelBtn" onclick="TG.accounting.cancelDuesEdit()">취소</button>' +
          '</div>'
        : '') +
      /* 1223-18: 2줄 = 단가 금액 + 단가 설정 버튼 */
      '<div class="dues-rate-row" id="duesRateRow"><div class="dues-rates" id="duesRates">청년 <b>' + C.won(cfg.worker) + '</b> · 대학생 <b>' + C.won(cfg.nonworker) + '</b></div>' +
      (can ? '<button type="button" class="btn ghost small" id="duesConfigBtn" onclick="TG.accounting.openDuesConfig()">단가 설정</button>' : '') + '</div>' +
      (editing ? '<div class="dues-edit-hint">체크를 바꾸고 <b>✅ 완료</b>를 누르면 새로 체크한 달이 <b>입금 반영 월</b>의 수입으로 자동 생성·갱신됩니다. 체크를 모두 해제하면 자동 수입도 삭제됩니다.</div>' : '') +
      '</div>';

    var headCells = '<tr><th class="dues-name-th">이름</th>' + [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map(function (mo) { return '<th>' + mo + '월</th>'; }).join('') + '</tr>';
    var paidCnt = 0, paidSum = 0;
    var rows = members.length ? members.map(function (m) {
      var att = C.attendance;
      var dn = (att && att.displayName) ? att.displayName(m) : (m.name || '');
      var curType = (att && att.duesTypeOf) ? att.duesTypeOf(m) : (m.duesType === 'nonworker' ? 'nonworker' : 'worker');
      var la = (att && att.isLongAbsent) ? att.isLongAbsent(m) : false;
      var cells = '';
      for (var mo = 1; mo <= 12; mo++) {
        var rec = A.duesRec(year, m.id, mo);
        var on = editing ? A.duesDraftOn(m.id, mo) : !!(rec && rec.paid);
        if (!editing && on) { paidCnt++; paidSum += Number(rec.amount) || 0; }
        if (editing) {
          cells += '<td class="dues-td"><button type="button" class="dues-cell-btn' + (on ? ' on' : '') + '" id="duesCell_' + C.esc(m.id) + '_' + mo + '" data-mid="' + C.esc(m.id) + '" data-m="' + mo + '" data-on="' + (on ? '1' : '0') + '" aria-pressed="' + (on ? 'true' : 'false') + '" aria-label="' + C.esc(dn) + ' ' + mo + '월 회비 ' + (on ? '납입' : '미납') + '" onclick="TG.accounting.toggleDuesCell(\'' + C.esc(m.id) + '\',' + mo + ')">' + (on ? '✓' : '') + '</button></td>';
        } else {
          var tip = on ? (mo + '월 · ' + (rec.paidYm || '') + ' 입금' + (rec.amount ? ' · ' + C.won(rec.amount) : '')) : (mo + '월 미납');
          cells += '<td class="dues-td"><span class="dues-cell' + (on ? ' on' : '') + '" data-mid="' + C.esc(m.id) + '" data-m="' + mo + '" title="' + C.esc(tip) + '" aria-label="' + C.esc(tip) + '">' + (on ? '✓' : '') + '</span></td>';
        }
      }
      return '<tr data-mid="' + C.esc(m.id) + '"' + (la ? ' class="dues-row-la"' : '') + '>' +
        '<th class="dues-name-cell" scope="row"><b>' + C.esc(dn) + '</b>' +
        ' <span class="dues-badge dues-' + curType + '" data-dues-type="' + curType + '" title="' + C.esc(A.duesTypeLabel(curType)) + '" aria-label="' + C.esc(A.duesTypeLabel(curType)) + '">' + C.esc(A.duesTypeShort(curType)) + '</span>' +
        (la ? ' <span class="pill la-badge">장기결석</span>' : '') +
        '</th>' + cells + '</tr>';
    }).join('') : '<tr><td colspan="13"><div class="empty">등록된 부서원이 없습니다.</div></td></tr>';

    var tbl = '<div class="card dues-card">' +
      '<div class="table-wrap dues-wrap" id="duesWrap"><table class="dues-tbl" id="duesTable"><thead>' + headCells + '</thead><tbody>' + rows + '</tbody></table></div>' +
      '<div class="dues-foot-note" id="duesSummary">' + year + '년 납입 완료 ' + paidCnt + '건 · ' + C.won(paidSum) + (hiddenLa ? ' · 장기결석 ' + hiddenLa + '명 숨김' : '') + ' <span class="dues-scroll-hint">· 표는 옆으로 밀어서 1~12월을 볼 수 있습니다</span></div>' +
      '<div class="foot-note">보기 전용으로 열리며, 오너·관리자·임원이 <b>✏️ 수정</b>을 누르면 1~12월 체크를 바꿀 수 있습니다 · 저장 시 새로 체크한 달이 <b>입금 반영 월</b>의 <b>수입</b>으로 자동 생성·업신되고, 모두 해제하면 그 자동 수입이 삭제됩니다 · 회비 단가는 <b>단가 설정</b>에서 바꿉니다 · 청년/대학생 전환일이 있는 부서원은 그 달부터 달라진 단가가 적용됩니다 · 장기결석자는 표에서 숨김(해제하면 다시 표시 · 기존 납입·자동 수입은 보존)</div>' +
      '</div>';
    return head + tbl;
  };
})();
