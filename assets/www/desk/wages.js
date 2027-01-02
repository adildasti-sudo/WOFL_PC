/* Salary bank match: tie a salary payment on the bank to the payslips it paid. */
(() => {
  const cents = v => Math.round((+v || 0) * 100);
  const isSalary = b => +b.money_out > 0
    && !/inter-account transfer/i.test(String(b.type || ''))
    && !/petty cash|cash on hand/i.test(String(b.payee || ''))
    && (/payroll|wps|salar|bonus|adjust/i.test([b.type, b.category, b.payee, b.notes].filter(Boolean).join(' '))
      || /^PAY-\d{4}-B\d+-[A-Z0-9]+-(SAL|BONUS|OTHER)$/i.test(String(b.ref || '').trim()))
    && !/Payroll line /.test(b.notes || '');

  // payslips and batch lines that a bank payment can pay; cash ones have their own cash entry
  function items(slips, lines, matches) {
    const done = new Set(matches.flatMap(m => m.parts.map(p => p.line || p.slip))), out = [];
    for (const s of slips) {
      if (/^CASH-/i.test(s.employee_code)) continue;
      const mine = lines.filter(l => l.payslip_id === s.id);
      for (const l of mine) if (l.method !== 'Cash' && !done.has(l.id)) out.push({ slip: s.id, line: l.id, amount: +l.amount, paid: l.paid_at, name: s.employee_name, period: s.period, payment_kind: l.payment_kind || 'Salary', transfer_ref: l.transfer_ref || '' });
      if (!mine.length && !done.has(s.id)) out.push({ slip: s.id, line: null, amount: +s.net, paid: s.paid_at, name: s.employee_name, period: s.period });
    }
    return out;
  }
  // unpaid items that add up to the bank amount exactly, or none
  function suggest(amount, list, reference) {
    const ref = String(reference || '').trim().toLowerCase();
    const byRef = ref && list.filter(x => !x.paid && x.transfer_ref && String(x.transfer_ref).trim().toLowerCase() === ref);
    if (byRef?.length && byRef.reduce((t, x) => t + cents(x.amount), 0) === cents(amount)) return byRef;
    const want = cents(amount), sums = new Map([[0, []]]);
    for (const x of list.filter(x => !x.paid)) for (const [sum, set] of [...sums]) {
      const next = sum + cents(x.amount);
      if (next <= want && !sums.has(next) && sums.size < 20000) sums.set(next, [...set, x]);
    }
    return sums.get(want) || [];
  }

  function view({ h, ok, pc, desk, money, slips, lines, run, button, section, drawer, data }) {
    const { bank, matches, from } = data, open = items(slips, lines, matches);
    const linked = new Set(matches.map(m => m.bank));
    const mark = async (table, ids, paid_at) => { if (ids.length) ok(await pc.from(table).update({ paid_at }).in('id', ids)); };
    const save = async (key, value) => { await desk.saveSetup(key, value); await desk.reload(); };

    const choose = b => {
      const pre = new Set(suggest(b.money_out, open, b.ref)), total = h('p', {}), ticks = [];
      const picked = () => ticks.filter(t => t.box.checked).map(t => t.x);
      const go = button('Match and mark paid', () => run(async () => {
        const list = picked(), fresh = list.filter(x => !x.paid);
        await mark('pay_lines', fresh.filter(x => x.line).map(x => x.line), b.day);
        await mark('payslips', fresh.filter(x => !x.line).map(x => x.slip), b.day);
        await save('salary_matches', [...matches, { bank: b.id, day: b.day, reference: b.ref || null, parts: list.map(x => ({ slip: x.slip, line: x.line, amount: x.amount, payment_kind: x.payment_kind, transfer_ref: x.transfer_ref || null, marked: !x.paid })) }]);
        return `Matched ${list.length} payroll transfer line(s).`;
      }), 'main');
      const count = () => {
        const sum = picked().reduce((t, x) => t + cents(x.amount), 0), left = cents(b.money_out) - sum;
        total.textContent = `Ticked AED ${money(sum / 100)} of ${money(b.money_out)}. Difference ${money(left / 100)}.`;
        go.disabled = !sum || left < 0;
      };
      const rows = [...open].sort((a, z) => z.period.localeCompare(a.period) || a.name.localeCompare(z.name)).map(x => {
        const box = h('input', { type: 'checkbox', checked: pre.has(x), onchange: count });
        ticks.push({ box, x });
        return h('label', { className: 'pick' }, box, h('span', {}, `${x.name}, ${x.period.slice(0, 7)} · ${x.payment_kind} · AED ${money(x.amount)}${x.transfer_ref ? ` · ${x.transfer_ref}` : ''}${x.paid ? ' (already marked paid)' : ''}`));
      });
      count();
      drawer(`Bank payment ${b.day}`, [h('p', {}, pre.size ? 'The ticked payslips add up exactly. Check the names before matching.' : 'No exact total found. Tick the people this payment covered.'), total, ...rows], go);
    };
    const undo = m => run(async () => {
      const mine = m.parts.filter(p => p.marked);
      await mark('pay_lines', mine.filter(p => p.line).map(p => p.line), null);
      await mark('payslips', mine.filter(p => !p.line).map(p => p.slip), null);
      await save('salary_matches', matches.filter(x => x.bank !== m.bank));
      return 'Match undone.';
    });

    const month = h('input', { type: 'month', value: from || '', ariaLabel: 'First pay month' });
    const waiting = bank.filter(b => isSalary(b) && !linked.has(b.id)).sort((a, z) => z.day.localeCompare(a.day));
    const row = (text, ...act) => h('div', { className: 'pr-toolbar' }, h('span', {}, text), h('span', { className: 'pr-space' }), ...act);
    return [
      section('Salaries owed on the balance sheet', h('p', {}, from ? `On, from pay month ${from}.` : 'Off. Choose the first pay month to include, then save.'),
        row('', month, button('Save', () => run(async () => { await save('salary_books_from', month.value || null); return 'Saved.'; })))),
      section(`Payroll transfers on the bank, not matched (${waiting.length})`, ...(waiting.length ? waiting.slice(0, 40).map(b => row(`${b.day} · AED ${money(b.money_out)} · ${b.type}${b.ref ? ` · ${b.ref}` : ''}`, button('Choose payslips', () => choose(b)))) : [h('p', {}, 'None.')])),
      section(`Matched (${matches.length})`, ...[...matches].reverse().slice(0, 20).map(m => row(`${m.day} · ${m.parts.length} transfer line(s) · AED ${money(m.parts.reduce((t, p) => t + cents(p.amount), 0) / 100)}${m.reference ? ` · ${m.reference}` : ''}`, button('Undo', () => undo(m)))))
    ];
  }

  const api = { isSalary, items, suggest, view };
  if (typeof module !== 'undefined') module.exports = api; else window.WoflWages = api;
})();
