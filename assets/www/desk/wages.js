/* Salary bank match: tie a salary payment on the bank to the payslips it paid. */
(() => {
  const cents = v => Math.round((+v || 0) * 100);
  const isSalary = b => +b.money_out > 0
    && !/inter-account transfer/i.test(String(b.type || ''))
    && !/petty cash|cash on hand/i.test(String(b.payee || ''))
    && (/payroll|wps|salar|bonus|adjust/i.test([b.type, b.category, b.payee, b.notes].filter(Boolean).join(' '))
      || /^PAY-\d{4}-B\d+-[A-Z0-9]+-(SAL|BONUS|OTHER)$/i.test(String(b.ref || '').trim()))
    && !/Payroll line /.test(b.notes || '');
  const id = value => String(value ?? '');

  // Only bank activity from the configured ERP start month belongs in this
  // work queue. Match IDs are stored in JSON and can come back as either
  // numbers or strings, so compare their stable string form.
  function unmatchedBank(bank, matches, from) {
    const linked = new Set((Array.isArray(matches) ? matches : []).map(m => id(m && m.bank)));
    const firstDay = /^\d{4}-\d{2}$/.test(String(from || '')) ? `${from}-01` : '';
    if (!firstDay) return [];
    return (Array.isArray(bank) ? bank : [])
      .filter(b => isSalary(b) && String(b.day || '') >= firstDay && !linked.has(id(b.id)))
      .sort((a, z) => String(z.day || '').localeCompare(String(a.day || '')));
  }

  // Payslips and batch lines that a bank payment can pay. A single payroll
  // line may be settled by several bank transfers, so expose only its
  // remaining amount after earlier match records are applied.
  function items(slips, lines, matches) {
    const lineMatched = new Map(), slipMatched = new Map(), out = [];
    for (const m of (Array.isArray(matches) ? matches : [])) for (const p of m.parts || []) {
      const amount = Math.max(0, +p.amount || 0);
      if (p.line) lineMatched.set(p.line, (lineMatched.get(p.line) || 0) + amount);
      else if (p.slip) slipMatched.set(p.slip, (slipMatched.get(p.slip) || 0) + amount);
    }
    for (const s of slips) {
      if (/^CASH-/i.test(s.employee_code)) continue;
      const mine = lines.filter(l => l.payslip_id === s.id);
      for (const l of mine) if (l.method !== 'Cash') {
        const originalAmount = Math.max(0, +l.amount || 0), matchedAmount = Math.min(originalAmount, lineMatched.get(l.id) || 0), remainingAmount = Math.round((originalAmount - matchedAmount) * 100) / 100;
        if (remainingAmount > 0.005) out.push({ slip: s.id, line: l.id, amount: remainingAmount, originalAmount, matchedAmount, paid: !!l.paid_at, name: s.employee_name, period: s.period, payment_kind: l.payment_kind || 'Salary', transfer_ref: l.transfer_ref || '' });
      }
      if (!mine.length) {
        const originalAmount = Math.max(0, +s.net || 0), matchedAmount = Math.min(originalAmount, slipMatched.get(s.id) || 0), remainingAmount = Math.round((originalAmount - matchedAmount) * 100) / 100;
        if (remainingAmount > 0.005) out.push({ slip: s.id, line: null, amount: remainingAmount, originalAmount, matchedAmount, paid: !!s.paid_at, name: s.employee_name, period: s.period, payment_kind: 'Salary', transfer_ref: '' });
      }
    }
    return out;
  }
  // unpaid items that add up to the bank amount exactly, or none
  function suggest(amount, list, reference) {
    const ref = String(reference || '').trim().toLowerCase();
    const byRef = ref && list.filter(x => x.transfer_ref && String(x.transfer_ref).trim().toLowerCase() === ref);
    if (byRef?.length && byRef.reduce((t, x) => t + cents(x.amount), 0) === cents(amount)) return byRef;
    const want = cents(amount), sums = new Map([[0, []]]);
    for (const x of list) for (const [sum, set] of [...sums]) {
      const next = sum + cents(x.amount);
      if (next <= want && !sums.has(next) && sums.size < 20000) sums.set(next, [...set, x]);
    }
    return sums.get(want) || [];
  }

  function view({ h, ok, pc, desk, money, slips, lines, run, button, section, drawer, data }) {
    const { bank, matches, from } = data, safeMatches = Array.isArray(matches) ? matches : [], open = items(slips, lines, safeMatches);
    const mark = async (table, ids, paid_at) => { if (ids.length) ok(await pc.from(table).update({ paid_at }).in('id', ids)); };
    const save = async (key, value) => { await desk.saveSetup(key, value); await desk.reload(); };

    const choose = b => {
      const suggested = suggest(b.money_out, open, b.ref), suggestedSet = new Set(suggested), total = h('p', {}), ticks = [];
      const picked = () => ticks.filter(t => t.box.checked).map(t => ({ ...t.x, amount: Math.round((+t.amount.value || 0) * 100) / 100 }));
      const go = button('Match and mark paid', () => run(async () => {
        const list = picked(), settled = x => x.originalAmount == null || x.amount >= x.originalAmount - 0.005, fresh = list.filter(x => !x.paid && settled(x));
        await mark('pay_lines', fresh.filter(x => x.line).map(x => x.line), b.day);
        await mark('payslips', fresh.filter(x => !x.line).map(x => x.slip), b.day);
        await save('salary_matches', [...safeMatches, { bank: b.id, day: b.day, reference: b.ref || null, parts: list.map(x => ({ slip: x.slip, line: x.line, amount: x.amount, payment_kind: x.payment_kind, transfer_ref: x.transfer_ref || null, marked: !x.paid && settled(x) })) }]);
        return `Matched ${list.length} payroll transfer line(s).`;
      }), 'main');
      const count = () => {
        const sum = picked().reduce((t, x) => t + cents(x.amount), 0), left = cents(b.money_out) - sum;
        total.textContent = `Selected AED ${money(sum / 100)} of ${money(b.money_out)} · Difference ${money(left / 100)}.`;
        go.disabled = !sum || left < 0;
      };
      const select = set => { ticks.forEach(t => { t.box.checked = set.has(t.x); }); count(); };
      const suggestedTotal = suggested.reduce((t, x) => t + cents(x.amount), 0) / 100;
      const suggestion = h('div', { className: 'payroll-match-tools' },
        h('div', {}, h('b', {}, suggested.length ? `Exact suggestion: ${suggested.length} line(s) · AED ${money(suggestedTotal)}` : 'No exact suggestion'),
          h('small', {}, suggested.length ? 'Nothing is selected yet. Review the suggestion before applying it.' : 'Search and select only the payroll lines covered by this bank payment.')),
        h('div', { className: 'bar' },
          button(suggested.length ? 'Use exact suggestion' : 'No exact suggestion', () => select(suggestedSet), suggested.length ? '' : 'muted'),
          button('Clear selection', () => select(new Set()))));
      const search = h('input', { type: 'search', placeholder: 'Find employee, month, payment type or reference…', ariaLabel: 'Find payroll line' });
      search.oninput = () => {
        const q = search.value.trim().toLowerCase();
        ticks.forEach(t => { t.row.hidden = !!q && !t.search.includes(q); });
      };
      const list = h('div', { className: 'payroll-match-list' });
      const rows = [...open].sort((a, z) => z.period.localeCompare(a.period) || a.name.localeCompare(z.name)).map(x => {
        const box = h('input', { type: 'checkbox', onchange: count });
        const amount = h('input', { type: 'number', step: '0.01', min: '0', max: x.amount, value: x.amount.toFixed(2), ariaLabel: `Amount to match for ${x.name}`, oninput: count });
        const label = `${x.name}, ${x.period.slice(0, 7)} · ${x.payment_kind} · Remaining AED ${money(x.amount)}${x.matchedAmount ? ` · Matched AED ${money(x.matchedAmount)}` : ''}${x.transfer_ref ? ` · ${x.transfer_ref}` : ''}${x.paid ? ' (batch marked paid)' : ''}`;
        const row = h('label', { className: 'pick payroll-match-row' }, box, h('span', {}, label), amount);
        ticks.push({ box, x, amount, row, search: label.toLowerCase() });
        return row;
      });
      list.replaceChildren(...rows);
      count();
      drawer(`Bank payment ${b.day} · AED ${money(b.money_out)}`, [h('p', {}, 'Select the employees paid by this bank transfer. The exact suggestion is optional and never selected automatically.'), suggestion, search, total, list], go);
    };
    const undo = m => run(async () => {
      const mine = (m.parts || []).filter(p => p.marked);
      await mark('pay_lines', mine.filter(p => p.line).map(p => p.line), null);
      await mark('payslips', mine.filter(p => !p.line).map(p => p.slip), null);
      await save('salary_matches', safeMatches.filter(x => id(x && x.bank) !== id(m && m.bank)));
      return 'Match undone.';
    });

    const month = h('input', { type: 'month', value: from || '', ariaLabel: 'First pay month' });
    const waiting = unmatchedBank(bank, safeMatches, from);
    const row = (text, ...act) => h('div', { className: 'pr-toolbar' }, h('span', {}, text), h('span', { className: 'pr-space' }), ...act);
    return [
      section('Salaries owed on the balance sheet', h('p', {}, from ? `On, from pay month ${from}.` : 'Off. Choose the first pay month to include, then save.'),
        row('', month, button('Save', () => run(async () => { await save('salary_books_from', month.value || null); return 'Saved.'; })))),
      section(`Payroll transfers on the bank, not matched (${waiting.length})`, ...(waiting.length ? waiting.slice(0, 40).map(b => row(`${b.day} · AED ${money(b.money_out)} · ${b.type}${b.ref ? ` · ${b.ref}` : ''}`, button('Choose payslips', () => choose(b)))) : [h('p', {}, 'None.')])),
      section(`Matched (${safeMatches.length})`, ...[...safeMatches].reverse().slice(0, 20).map(m => row(`${m.day} · ${(m.parts || []).length} transfer line(s) · AED ${money((m.parts || []).reduce((t, p) => t + cents(p.amount), 0) / 100)}${m.reference ? ` · ${m.reference}` : ''}`, button('Undo', () => undo(m)))))
    ];
  }

  const api = { isSalary, items, suggest, unmatchedBank, view };
  if (typeof module !== 'undefined') module.exports = api; else window.WoflWages = api;
})();
