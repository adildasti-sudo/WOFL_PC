/* Loans, salary advances and one-time or recurring deductions: balances, schedules and the two Payroll screens.
   The database (pay_apply) decides what each payslip takes; this file only shows it and records changes. */
(() => {
  const cents = n => Math.round((+n || 0) * 100);
  const nextMonth = (m, n = 1) => new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7) - 1 + n, 1)).toISOString().slice(0, 7);
  const isLoan = s => s.kind === 'Loan' || s.kind === 'Salary advance';

  // every payslip line and receipt of one schedule, oldest first, with the balance after each
  function statement(sch, slips, receipts) {
    const rows = [
      ...slips.flatMap(s => s.deductions.filter(l => l.schedule_id === sch.id).map(l => ({ day: s.paid_at || s.pay_date, month: s.period.slice(0, 7),
        what: s.paid_at ? 'Taken from salary' : 'On a draft payslip', amount: +l.amount, paid: !!s.paid_at }))),
      ...receipts.filter(r => r.schedule_id === sch.id).map(r => ({ id: r.id, day: r.day, month: r.day.slice(0, 7), what: r.kind === 'Repaid' ? 'Repaid outside payroll' : 'Written off', amount: +r.amount, paid: true }))]
      .sort((a, b) => a.day.localeCompare(b.day));
    let left = cents(sch.total);
    return rows.map(r => ({ ...r, balance: sch.total === null ? null : (left -= cents(r.amount)) / 100 }));
  }
  function state(sch, slips, receipts, month) {
    const rows = statement(sch, slips, receipts), add = list => list.reduce((t, r) => t + cents(r.amount), 0);
    const done = add(rows.filter(r => r.paid)), drafted = add(rows.filter(r => !r.paid));
    const balance = sch.total === null ? null : (cents(sch.total) - done) / 100;
    const label = balance !== null && balance <= 0 ? 'Completed' : sch.status === 'Closed' || (sch.last_month && sch.last_month.slice(0, 7) < month) ? 'Closed'
      : sch.status === 'Paused' && !(sch.resume_month && sch.resume_month.slice(0, 7) <= month) ? 'Paused' : sch.first_month.slice(0, 7) > month ? 'Upcoming' : 'Active';
    return { rows, done: done / 100, drafted: drafted / 100, balance, label, open: !['Completed', 'Closed'].includes(label) };
  }
  // the months still to come, if each takes the usual instalment
  function projection(sch, slips, receipts, skips, month, limit = 120) {
    const now = state(sch, slips, receipts, month);
    if (!now.open) return [];
    let left = sch.total === null ? Infinity : cents(sch.total) - cents(now.done) - cents(now.drafted), m = sch.first_month.slice(0, 7);
    if (m < month) m = month;
    if (now.label === 'Paused') { if (!sch.resume_month) return []; m = sch.resume_month.slice(0, 7); }
    const drafted = new Set(now.rows.filter(r => !r.paid).map(r => r.month)), taken = new Set(now.rows.filter(r => r.what === 'Taken from salary').map(r => r.month));
    const out = [], last = sch.last_month ? sch.last_month.slice(0, 7) : '9999-12';
    for (let i = 0; i < limit && left > 0 && m <= last; i++, m = nextMonth(m)) {
      if (drafted.has(m) || taken.has(m)) continue;
      const skip = skips.find(k => k.schedule_id === sch.id && k.period.slice(0, 7) === m);
      const amount = Math.min(left, cents(skip ? skip.amount : sch.instalment));
      left -= amount;
      out.push({ month: m, amount: amount / 100, balance: sch.total === null ? null : left / 100 });
    }
    return out;
  }
  // loan money recovered or written off that the accounts must move out of Employee loans
  function recovered(schedules, slips, receipts) {
    const posted = new Map(schedules.filter(s => s.post_to_accounts && isLoan(s)).map(s => [s.id, s]));
    return [
      ...slips.filter(s => s.paid_at).flatMap(s => s.deductions.filter(l => posted.has(l.schedule_id)).map(l => ({ key: `${s.id}:${l.schedule_id}`, day: s.paid_at, name: s.employee_name, amount: +l.amount }))),
      ...receipts.filter(r => r.kind === 'Written off' && posted.has(r.schedule_id)).map(r => ({ key: r.id, day: r.day, name: posted.get(r.schedule_id).title, amount: +r.amount }))]
      .sort((a, b) => a.key.localeCompare(b.key));
  }

  let filter = 'Open', find = '';
  /* c: what the Payroll screen lends this one. mode: 'Loans' or 'Deductions'. */
  function view(c, mode) {
    const { h, money, monthName, nice, today, pc, ok, field } = c;
    const loans = mode === 'Loans', month = today().slice(0, 7);
    if (!c.ready) return [c.empty('Loans and deductions need the latest database update. Run supabase/phase21.sql in the petty cash project, then reopen Payroll.')];
    const nameOf = code => c.staff.find(e => e.employee_code === code)?.employee_name || code;
    const all = c.schedules.filter(s => isLoan(s) === loans).map(s => ({ s, ...state(s, c.slips, c.receipts, month) }));
    const bar = x => x.s.total === null ? '' : h('progress', { max: +x.s.total, value: x.done, ariaLabel: `${money(x.done)} of ${money(x.s.total)} recovered` });
    const saveAndApply = async () => { ok(await pc.rpc('pay_apply')); };

    function edit(s = {}) {
      const taken = s.id ? statement(s, c.slips, c.receipts).length : 0;
      const [el, emp] = field('Employee', '', ['', ...c.staff.filter(e => e.active || e.employee_code === s.employee_code).map(e => e.employee_code)]);
      [...emp.options].forEach(o => { o.text = o.value ? `${nameOf(o.value)} (${o.value})` : 'Choose'; });
      const [kl, kind] = field('Type', '', loans ? ['Loan', 'Salary advance'] : ['One-time', 'Recurring']);
      const [cl, category] = field('Reason (sets the legal limit)', '', ['Other', 'Violation fine', 'Damage', 'Overpayment', 'Court order']);
      const input = (label, type, value) => { const [l, i] = field(label, type); if (type === 'number') { i.step = '0.01'; i.min = '0'; } i.value = value ?? ''; return [l, i]; };
      const [tl, title] = input(loans ? 'Name on payslip' : 'What it is for (shown on payslip)', 'text', s.title || (loans ? 'Loan repayment' : ''));
      const [al, total] = input(loans ? 'Amount given (AED)' : 'Total to collect (AED)', 'number', s.total);
      const [il, each] = input('Deduct each month (AED)', 'number', s.instalment);
      const [ml, count] = input('or number of months', 'number', ''); count.step = '1';
      const [dl, issued] = input(loans ? 'Date given' : 'Date recorded', 'date', s.issued_on || today());
      const [fl, first] = input('First deduction month', 'month', s.first_month?.slice(0, 7) || month);
      const [ll, last] = input('Stop after month (blank: no end)', 'month', s.last_month?.slice(0, 7));
      const [nl, noteBox] = input('Note', 'text', s.note);
      const tick = (text, checked) => { const box = h('input', { type: 'checkbox', checked }); return [h('label', { className: 'pick' }, box, ' ' + text), box]; };
      const [ol, consent] = tick('The employee has agreed in writing', s.consent || false);
      const [pl, post] = tick('Record in the accounts as Employee loans', s.id ? s.post_to_accounts : true);
      emp.value = s.employee_code || ''; kind.value = s.kind || (loans ? 'Loan' : 'One-time'); category.value = s.category || 'Other';
      if (taken) emp.disabled = true;
      const plan = h('p', { className: 'pr-plan', role: 'status' });
      const refresh = () => {
        const once = kind.value === 'One-time', repeat = kind.value === 'Recurring';
        al.firstChild.textContent = once ? 'Amount (AED)' : repeat ? 'Stop when this much is collected (blank: no limit)' : loans ? 'Amount given (AED)' : 'Total to collect (AED)';
        il.hidden = once; ml.hidden = !loans; ll.hidden = !repeat; cl.hidden = loans; pl.hidden = !loans;
        const t = cents(total.value), e = once ? t : cents(each.value), e0 = c.staff.find(x => x.employee_code === emp.value);
        const wage = e0 ? cents(e0.basic) + cents(e0.housing) + cents(e0.transport) + cents(e0.other) : 0;
        const months = t && e ? Math.ceil(t / e) : 0, over = wage && e > wage * (kind.value === 'Salary advance' ? 0.2 : { 'Violation fine': 0.05, Damage: 1 / 6, Overpayment: 0.2, 'Court order': 0.25 }[category.value] || 0.5);
        plan.textContent = [months && !once ? `${months} month(s), finishing ${monthName(nextMonth(first.value || month, months - 1))}.` : '',
          over ? 'This is more than the legal limit for one month, so each payslip takes only the limit and the rest carries forward.' : ''].filter(Boolean).join(' ');
      };
      count.oninput = () => { if (+count.value > 0 && +total.value > 0) each.value = (Math.ceil(cents(total.value) / Math.floor(+count.value)) / 100).toFixed(2); refresh(); };
      [emp, kind, category, total, each, first].forEach(i => { i.addEventListener('input', refresh); i.addEventListener('change', refresh); });
      refresh();
      c.drawer(s.id ? `Edit ${loans ? 'loan' : 'deduction'}` : loans ? 'New loan or advance' : 'New deduction',
        [c.group(loans ? 'Loan' : 'Deduction', [el, kl, cl, tl, al, dl]), c.group('Repayment', [il, ml, fl, ll, nl]), plan, ol, pl],
        c.button('Save', () => c.run(async () => {
          const once = kind.value === 'One-time', sum = +total.value || null;
          const row = { employee_code: emp.value, kind: kind.value, category: loans ? 'Other' : category.value, title: title.value.trim(), total: sum, instalment: once ? sum : +each.value || null,
            issued_on: issued.value, first_month: first.value && `${first.value}-01`, last_month: kind.value === 'Recurring' && last.value ? `${last.value}-01` : null,
            consent: consent.checked, post_to_accounts: loans && post.checked, note: noteBox.value.trim() || null };
          if (!row.employee_code) throw new Error('Choose the employee.');
          if (!row.title) throw new Error('Type what it is for.');
          if (kind.value !== 'Recurring' && !(row.total > 0)) throw new Error('Type the amount.');
          if (!(row.instalment > 0)) throw new Error('Type the monthly amount.');
          if (!row.first_month || !row.issued_on) throw new Error('Choose the dates.');
          if (!row.consent && row.category !== 'Court order') throw new Error('UAE law needs the employee’s written agreement. Tick the box once you have it.');
          if (row.post_to_accounts) await c.ensureLoanAccount();
          ok(await (s.id ? pc.from('pay_schedules').update(row).eq('id', s.id) : pc.from('pay_schedules').insert(row)));
          await saveAndApply();
        }), 'main'));
    }

    function open(x) {
      const s = x.s, left = x.balance;
      const set = change => c.run(async () => { ok(await pc.from('pay_schedules').update(change).eq('id', s.id)); await saveAndApply(); });
      const [rl, amount] = field('Amount (AED)', 'number'), [dl, day] = field('Date', 'date'), [kl, how] = field('What happened', '', ['Repaid', 'Written off']), [nl, noteBox] = field('Note');
      amount.step = '0.01'; day.value = today();
      const [ml, resume] = field('Resume from month (blank: until you resume)', 'month'); resume.value = s.resume_month?.slice(0, 7) || '';
      const coming = projection(s, c.slips, c.receipts, c.skips, month, 36);
      const exportStatement = async () => {
        await window.woflLoadXlsx();
        const book = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([['Employee', nameOf(s.employee_code)], ['For', s.title], ['Total', s.total === null ? '' : +s.total], [],
          ['Date', 'Month', 'Entry', 'Amount', 'Balance'], ...x.rows.map(r => [r.day, r.month, r.what, r.amount, r.balance ?? ''])]), 'Statement');
        XLSX.writeFile(book, `WOFL-statement-${s.employee_code}-${s.issued_on}.xlsx`);
      };
      c.drawer(`${s.title}, ${nameOf(s.employee_code)}`, [
        h('div', { className: 'pr-stats' }, c.stat(s.total === null ? 'Each month' : 'Still owed', 'AED ' + money(s.total === null ? s.instalment : left), x.label), c.stat('Recovered', money(x.done), x.drafted ? `${money(x.drafted)} more on drafts` : '')),
        bar(x),
        c.facts([['Type', s.kind + (s.kind === 'One-time' || s.kind === 'Recurring' ? `, ${s.category.toLowerCase()}` : '')], ['Total', s.total === null ? 'No fixed total' : money(s.total)], ['Monthly', money(s.instalment)],
          ['Recorded', nice(s.issued_on)], ['Starts', monthName(s.first_month.slice(0, 7))], ['Written agreement', s.consent ? 'Yes' : 'No'], ['Note', s.note]]),
        c.section('History', x.rows.length ? c.grid([['Date', r => nice(r.day)], ['Entry', r => r.what], ['Amount', r => money(r.amount), 1], ['Balance', r => r.balance === null ? '—' : money(r.balance), 1]], x.rows) : c.empty('Nothing taken yet.')),
        coming.length ? c.section('Coming deductions', c.grid([['Month', r => monthName(r.month)], ['Amount', r => money(r.amount), 1], ['Balance after', r => r.balance === null ? '—' : money(r.balance), 1]], coming.slice(0, 12)),
          coming.length > 12 ? h('small', {}, `and ${coming.length - 12} more month(s)`) : '') : '',
        x.open && s.total !== null ? c.group('Record money received, or write off', [kl, rl, dl, nl, c.button('Record it', () => c.run(async () => {
          if (!(+amount.value > 0) || !day.value) throw new Error('Type the amount and date.');
          ok(await pc.from('pay_receipts').insert({ schedule_id: s.id, day: day.value, amount: +amount.value, kind: how.value, note: noteBox.value.trim() || null }));
          await saveAndApply();
        }))]) : '',
        x.open ? c.group('Pause or stop', [ml, x.label === 'Paused' ? c.button('Resume now', () => set({ status: 'Active', resume_month: null }))
          : c.button('Pause', () => set({ status: 'Paused', resume_month: resume.value ? `${resume.value}-01` : null })), c.confirmButton('Close for good', async () => {
          ok(await pc.from('pay_schedules').update({ status: 'Closed' }).eq('id', s.id)); await saveAndApply(); })]) : ''],
      [c.button('Statement (Excel)', exportStatement), s.status === 'Closed' ? c.button('Reopen', () => set({ status: 'Active' }), 'main') : c.button('Edit', () => edit(s), 'main'),
        x.rows.length ? '' : c.confirmButton('Delete', async () => { ok(await pc.from('pay_schedules').delete().eq('id', s.id)); await saveAndApply(); })]);
    }

    const holder = h('div', {});
    const show = () => {
      const rows = all.filter(x => (filter === 'Open') === x.open && `${nameOf(x.s.employee_code)} ${x.s.employee_code} ${x.s.title}`.toLowerCase().includes(find.toLowerCase()))
        .sort((a, b) => nameOf(a.s.employee_code).localeCompare(nameOf(b.s.employee_code)));
      holder.replaceChildren(rows.length ? c.grid([['Employee', x => c.person(nameOf(x.s.employee_code), x.s.title)], ['Type', x => x.s.kind],
        ['Total', x => x.s.total === null ? '—' : money(x.s.total), 1], ['Monthly', x => money(x.s.instalment), 1],
        ['Recovered', x => h('div', { className: 'pr-progress' }, money(x.done), bar(x)), 1], ['Still owed', x => x.balance === null ? '—' : h('b', {}, money(x.balance)), 1],
        ['Status', x => c.badge(x.label)]], rows, open) : c.empty(all.length ? 'Nothing matches.' : loans ? 'No loans or advances yet.' : 'No deductions yet.'));
    };
    const search = h('input', { type: 'search', placeholder: 'Search name or title', value: find, ariaLabel: 'Search', oninput: () => { find = search.value; show(); } });
    show();
    const live = all.filter(x => x.open);
    const total = (list, f) => list.reduce((t, x) => t + cents(f(x)), 0) / 100;
    const nextTake = x => { if (x.label !== 'Active' || x.rows.some(r => r.month === month && r.what === 'Taken from salary')) return 0; const skip = c.skips.find(k => k.schedule_id === x.s.id && k.period.slice(0, 7) === month);
      return Math.min(skip ? +skip.amount : +x.s.instalment, x.balance === null ? Infinity : x.balance); };
    return [
      h('div', { className: 'pr-stats' },
        loans ? c.stat('Outstanding', 'AED ' + money(total(live, x => x.balance)), `${live.length} open`) : c.stat('Open deductions', String(live.length), `${live.filter(x => x.s.kind === 'Recurring').length} recurring`),
        c.stat(`Due in ${monthName(month)}`, 'AED ' + money(total(live, nextTake)), 'Before legal limits'),
        c.stat('Recovered to date', money(total(all, x => x.done)), 'Salary and direct repayments'),
        c.stat('Paused', String(all.filter(x => x.label === 'Paused').length), 'Not being deducted')),
      h('div', { className: 'pr-toolbar' }, h('div', { className: 'pr-seg' }, ['Open', 'Finished'].map(f => c.button(`${f} (${all.filter(x => (f === 'Open') === x.open).length})`, () => c.go(() => { filter = f; }), f === filter ? 'sel' : ''))),
        search, h('span', { className: 'pr-space' }), c.button(loans ? '+ New loan or advance' : '+ New deduction', () => edit(), 'main')),
      holder];
  }

  const api = { statement, state, projection, recovered, isLoan, view };
  if (typeof module !== 'undefined') module.exports = api; else window.WoflLoans = api;
})();
