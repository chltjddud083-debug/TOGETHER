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
  A.state = { month: '' };
  A.form = null;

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
        title: String(e.title || ''),
        amount: Math.max(0, Math.round(Number(e.amount) || 0)),
        memo: String(e.memo || ''),
        authorKey: e.authorKey || '',
        authorName: e.authorName || '',
        createdAt: e.createdAt || 0,
        updatedAt: e.updatedAt || 0
      });
    }
    out.sort(function (a, b) { return (a.date || '').localeCompare(b.date || '') || (a.createdAt || 0) - (b.createdAt || 0); });
    return out;
  };

  A.listMonth = function (ym) {
    if (!validYm(ym)) ym = A.ensureMonth();
    var income = [], expense = [];
    A.entries().forEach(function (e) {
      if (e.date.slice(0, 7) !== ym) return;
      (e.type === 'expense' ? expense : income).push(e);
    });
    return { income: income, expense: expense };
  };

  /* 당월 합계 · 전월 이월 잔액(이 달 이전 모든 기록 수입−지출) · 누적 수입/지출(이 달 말까지) · 현재 잔액(이월 포함) */
  A.summary = function (ym) {
    if (!validYm(ym)) ym = A.ensureMonth();
    var monthIncome = 0, monthExpense = 0, prevIncome = 0, prevExpense = 0, cumIncome = 0, cumExpense = 0;
    A.entries().forEach(function (e) {
      var eym = e.date.slice(0, 7);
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
  A.num = function (n) { return (Number(n) || 0).toLocaleString('ko-KR'); };

  /* ---------------- 월 이동 · 렌더 ---------------- */
  A.setMonth = function (ym) {
    if (!validYm(ym)) { A.render(C.$('app')); return; }
    A.state.month = ym;
    A.render(C.$('app'));
  };

  A.stepMonth = function (n) {
    var cur = A.ensureMonth().split('-');
    var d = new Date(+cur[0], +cur[1] - 1 + (Number(n) || 0), 1);
    A.state.month = d.getFullYear() + '-' + pad2(d.getMonth() + 1);
    A.render(C.$('app'));
  };

  function rowHtml(e) {
    var t = A.TYPE[e.type] || A.TYPE.income;
    var d = e.date.slice(5, 7) + '/' + e.date.slice(8, 10);
    return '<button type="button" class="acc-row acc-row-' + t.cls + '" data-id="' + C.esc(e.id) + '" data-type="' + t.cls + '" onclick="TG.accounting.rowClick(\'' + C.esc(e.id) + '\')" title="' + C.esc(e.title || '') + '">' +
      '<span class="acc-row-date">' + d + '</span>' +
      '<span class="acc-row-amt">' + t.sign + A.num(e.amount) + '원</span>' +
      '<span class="acc-row-title">' + C.esc(e.title || '(내역 없음)') + (e.memo ? ' <span class="acc-memo-ico" aria-label="메모 있음">📝</span>' : '') + '</span>' +
      '</button>';
  }

  function colHtml(type, list, total) {
    var t = A.TYPE[type];
    var cap = type === 'income' ? 'Income' : 'Expense';
    var rows = list.length ? list.map(rowHtml).join('') : '<div class="acc-empty">내역이 없습니다</div>';
    return '<section class="acc-col acc-col-' + t.cls + '" id="acc' + cap + 'Col">' +
      '<div class="acc-col-head"><span class="acc-col-dot"></span>' + t.label + ' <span class="acc-col-count">' + list.length + '건</span></div>' +
      '<div class="acc-list" id="acc' + cap + 'List">' + rows + '</div>' +
      '<div class="acc-col-foot"><span>당월 ' + t.label + ' 합계</span><b id="acc' + cap + 'Total">' + C.won(total) + '</b></div>' +
      '</section>';
  }

  function printTableHtml(type, list, total) {
    var t = A.TYPE[type];
    var cap = type === 'income' ? 'Income' : 'Expense';
    var rows = list.length ? list.map(function (e) {
      return '<tr><td class="ap-date">' + e.date.slice(5).replace('-', '/') + '</td>' +
        '<td class="ap-title">' + C.esc(e.title || '') + (e.memo ? '<div class="ap-memo">' + C.esc(e.memo) + '</div>' : '') + '</td>' +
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

  A.render = function (root) {
    if (!root) return;
    var ym = A.ensureMonth();
    var list = A.listMonth(ym);
    var s = A.summary(ym);
    var can = A.canEdit();
    var me = C.auth.me();
    var label = A.monthLabel(ym);
    var today = C.today();
    root.innerHTML = '<div class="page acc-page" id="accPage" data-month="' + ym + '">' +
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
            (can ?
              '<button type="button" class="btn primary small acc-add-btn acc-add-in" id="accAddIncome" onclick="TG.accounting.openForm(\'income\')">＋ 수입</button>' +
              '<button type="button" class="btn primary small acc-add-btn acc-add-ex" id="accAddExpense" onclick="TG.accounting.openForm(\'expense\')">＋ 지출</button>'
              : '<span class="muted small acc-readonly" id="accReadonly">🔒 열람 전용</span>') +
          '</div>' +
        '</div>' +
        '<div class="acc-ledger" id="accLedger">' +
          colHtml('income', list.income, s.monthIncome) +
          colHtml('expense', list.expense, s.monthExpense) +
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
      '<div class="acc-print-area" id="accPrintArea">' + A.printHtml(ym, list, s, me) + '</div>' +
      '</div>';
  };

  /* ---------------- 내역 보기 · 입력/수정/삭제 ---------------- */
  A.rowClick = function (id) {
    var e = (C.data.together_accounting || {})[id]; if (!e) return;
    if (A.canEdit()) { A.openForm(e.type === 'expense' ? 'expense' : 'income', id); return; }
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
    A.form = { id: id || null, type: ty };
    var title = (id ? '✏️ ' : '➕ ') + (ty === 'expense' ? '지출' : '수입') + (id ? ' 수정' : ' 추가');
    var html = '' +
      '<div class="acc-form-type" role="group" aria-label="구분">' +
        '<button type="button" class="acc-type-btn acc-type-in' + (ty === 'income' ? ' on' : '') + '" id="accTypeIncome" data-acctype="income" onclick="TG.accounting.setFormType(\'income\')">수입</button>' +
        '<button type="button" class="acc-type-btn acc-type-ex' + (ty === 'expense' ? ' on' : '') + '" id="accTypeExpense" data-acctype="expense" onclick="TG.accounting.setFormType(\'expense\')">지출</button>' +
      '</div>' +
      '<div class="form-grid">' +
        '<label class="cfg-lab" for="accDate">날짜<input class="input" id="accDate" type="date" value="' + C.esc(defDate) + '"></label>' +
        '<label class="cfg-lab" for="accAmount">금액 (원)<input class="input" id="accAmount" type="text" inputmode="numeric" placeholder="0" value="' + (e ? A.num(e.amount) : '') + '" oninput="TG.accounting.fmtAmountInput(this)"></label>' +
      '</div>' +
      '<label class="flabel" for="accTitle">내역명 <span class="acc-req">(필수)</span></label>' +
      '<input class="input" id="accTitle" type="text" maxlength="60" placeholder="' + (ty === 'expense' ? '예: 간식비 · 활동비' : '예: 주일 헌금 · 회비') + '" value="' + C.esc(e ? (e.title || '') : '') + '">' +
      '<label class="flabel" for="accMemo">메모 (선택)</label>' +
      '<textarea class="input textarea" id="accMemo" rows="3" placeholder="결제처·비고 등">' + C.esc(e ? (e.memo || '') : '') + '</textarea>' +
      '<div class="modal-actions acc-form-actions">' +
        (id ? '<button type="button" class="btn ghost small danger acc-del-btn" id="accDelBtn" onclick="TG.accounting.confirmDelete(\'' + C.esc(id) + '\')">🗑 삭제</button>' : '') +
        '<span class="acc-actions-spacer"></span>' +
        '<button type="button" class="btn ghost" onclick="TG.closeModal()">취소</button>' +
        '<button type="button" class="btn primary" id="accSaveBtn" onclick="TG.accounting.saveForm()">' + (id ? '수정 저장' : '저장') + '</button>' +
      '</div>';
    C.modal(title, html);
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

  A.saveForm = async function () {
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
      if (id) {
        await C.db.patch('together_accounting/' + id, { type: type, date: date, title: title, amount: amount, memo: memo, updatedAt: Date.now() });
        C.toast('수정되었습니다.', 'success');
      } else {
        var key = 'a' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
        var rec = {
          id: key, type: type, date: date, title: title, amount: amount, memo: memo,
          authorKey: me.key, authorName: me.name || me.id || '', createdAt: Date.now(), updatedAt: Date.now()
        };
        await C.db.set('together_accounting/' + key, rec);
        C.toast(type === 'expense' ? '지출이 저장되었습니다.' : '수입이 저장되었습니다.', 'success');
      }
      A.state.month = date.slice(0, 7);
      C.haptic('success');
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
        if (A.form && A.form.id === id) { A.form = null; C.closeModal(); }
        C.haptic('check');
        C.toast('삭제되었습니다.');
        A.render(C.$('app'));
      } catch (err) {}
    });
  };

  /* ---------------- 엑셀(CSV) 추출 — UTF-8 BOM으로 한글 깨짐 없음 ---------------- */
  function csvCell(v) {
    var s = String(v == null ? '' : v);
    if (/[",\r\n]/.test(s) || /^\s|\s$/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
    return s;
  }
  function csvRow(arr) { return arr.map(csvCell).join(','); }
  A.csvName = function (ym) {
    if (!validYm(ym)) ym = A.ensureMonth();
    return '동행부_회계장부_' + ym + '.csv';
  };
  /* 2단 좌우(수입|지출) 행 + 하단 요약행. BOM(\uFEFF) 포함 CSV 문자열 */
  A.csv = function (ym) {
    if (!validYm(ym)) ym = A.ensureMonth();
    var list = A.listMonth(ym), s = A.summary(ym), label = A.monthLabel(ym);
    var me = C.auth.me();
    var lines = [];
    lines.push(csvRow(['광양교회 청년회 동행부 회계장부']));
    lines.push(csvRow(['기준 월', label]));
    lines.push(csvRow(['출력일', C.today().replace(/-/g, '.')]));
    lines.push(csvRow(['작성자', me ? (me.name || me.id || '') : '']));
    lines.push(csvRow(['단위', '원']));
    lines.push('');
    lines.push(csvRow(['수입', '', '', '', '지출', '', '', '']));
    lines.push(csvRow(['날짜', '내역', '메모', '금액', '날짜', '내역', '메모', '금액']));
    var n = Math.max(list.income.length, list.expense.length);
    for (var i = 0; i < n; i++) {
      var inc = list.income[i], exp = list.expense[i];
      lines.push(csvRow([
        inc ? inc.date : '', inc ? inc.title : '', inc ? inc.memo : '', inc ? inc.amount : '',
        exp ? exp.date : '', exp ? exp.title : '', exp ? exp.memo : '', exp ? exp.amount : ''
      ]));
    }
    lines.push(csvRow(['당월 수입 합계', '', '', s.monthIncome, '당월 지출 합계', '', '', s.monthExpense]));
    lines.push('');
    lines.push(csvRow(['구분', '금액']));
    [
      ['당월 수입 합계', s.monthIncome],
      ['당월 지출 합계', s.monthExpense],
      ['당월 수지', s.monthNet],
      ['전월 이월 잔액', s.prevCarry],
      ['누적 수입', s.cumIncome],
      ['누적 지출', s.cumExpense],
      ['현재 잔액 (이월 포함)', s.balance]
    ].forEach(function (r) { lines.push(csvRow([r[0], r[1]])); });
    return '\uFEFF' + lines.join('\r\n') + '\r\n';
  };
  A.exportExcel = function () {
    var ym = A.ensureMonth();
    var csv = A.csv(ym);
    var name = A.csvName(ym);
    try {
      var blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      var U = window.URL || window.webkitURL;
      var url = U.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url; a.download = name; a.style.display = 'none';
      (document.body || document.documentElement).appendChild(a);
      a.click();
      if (a.parentNode) a.parentNode.removeChild(a);
      setTimeout(function () { try { U.revokeObjectURL(url); } catch (e) {} }, 2000);
      A.lastExport = { name: name, csv: csv, ym: ym };
      C.haptic('success');
      C.toast(A.monthLabel(ym) + ' 회계장부 엑셀(CSV)을 저장했어요.', 'success');
      return true;
    } catch (e) {
      C.toast('엑셀 저장을 준비하지 못했습니다.', 'error');
      return false;
    }
  };

  A.print = function () {
    try { C.toast('인쇄 창이 열리면 "PDF로 저장"을 선택하세요.', 'info'); } catch (e) {}
    try { window.print(); } catch (e) {}
  };
})();
