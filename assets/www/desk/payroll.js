/* Cash Desk -> Payroll: employees, monthly pay run, send, payment and bank list. */
(() => {
  let month = '', view = 'Pay run', who = '', filter = 'Active', search = '';
  const nice = d => new Date(d + 'T00:00').toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
  const yearsOn = (d, n) => `${+d.slice(0, 4) + n}${d.slice(4) === '-02-29' ? '-02-28' : d.slice(4)}`;
  const PAY = [['basic', 'Basic salary'], ['housing', 'Housing allowance'], ['transport', 'Transport allowance'], ['other', 'Other allowance']];
  const EXTRA = 'Bonus / adjustment', CUT = 'Other deduction', ADVANCE = 'Advance recovery';
  const cents = n => Math.round((+n || 0) * 100);
  const amount = (list, label) => (list.find(l => l.label === label) || {}).amount || '';

  window.WoflPayroll = ({ h, ok, field, table, money, today, pc }) => {
    const box = h('div', { className: 'payroll' }, h('p', {}, 'Loading…'));
    month = month || today().slice(0, 7);
    const msg = h('p', { className: 'msg', role: 'status' });
    const read = async (name, order) => {
      const out = [];
      for (let from = 0; ; from += 1000) {
        const rows = ok(await pc.from(name).select('*').order(order).order('id').range(from, from + 999));
        out.push(...rows); if (rows.length < 1000) return out;
      }
    };
    const run = async job => {
      msg.textContent = 'Working…';
      try { const note = await job(); await load(); msg.textContent = note || 'Done.'; }
      catch (e) { msg.textContent = e.message; }
    };
    const button = (text, onclick, main) => h('button', { type: 'button', className: main ? 'main' : '', onclick }, text);
    // the second tap confirms
    const confirmButton = (text, job) => button(text, e => {
      if (e.target.textContent === text) e.target.textContent = 'Tap again: ' + text; else run(job);
    });

    async function load() {
      const [staff, slips, users] = await Promise.all([read('pay_employees', 'employee_name'), read('payslips', 'period'),
        pc.from('profiles').select('user_id,email').eq('approved', true).then(ok)]);
      const period = month + '-01', days = new Date(+month.slice(0, 4), +month.slice(5), 0).getDate();
      const list = slips.filter(s => s.period === period).sort((a, b) => a.employee_name.localeCompare(b.employee_name));
      const unpaid = list.filter(s => !s.paid_at);
      const total = (rows, key) => money(rows.reduce((t, r) => t + cents(r[key]), 0) / 100);
      const recovered = code => slips.filter(s => s.employee_code === code)
        .flatMap(s => s.deductions).filter(l => l.label === ADVANCE).reduce((t, l) => t + cents(l.amount), 0);
      const due = e => Math.max(0, cents(e.advance_total) - recovered(e.employee_code)) / 100;

      const createRun = async () => {
        const have = new Set(list.map(s => s.employee_code));
        const rows = staff.filter(e => e.active && !have.has(e.employee_code) && (!e.join_date || e.join_date <= `${month}-${days}`)).map(e => {
          const recover = Math.min(+e.advance_monthly, due(e));
          return {
            employee_code: e.employee_code, employee_name: e.employee_name, designation: e.designation, period,
            pay_date: `${month}-${Math.min(27, days)}`, recipient: e.recipient,
            lop_days: e.join_date && e.join_date.startsWith(month) ? +e.join_date.slice(8) - 1 : 0,
            earnings: PAY.filter(([k]) => +e[k]).map(([k, label]) => ({ label, amount: +e[k] })),
            deductions: recover ? [{ label: ADVANCE, amount: recover }] : []
          };
        });
        if (!rows.length) return 'Every active employee already has a payslip for this month.';
        ok(await pc.from('payslips').insert(rows));
        return `${rows.length} draft payslip(s) created.`;
      };
      const send = async () => {
        const ids = list.filter(s => !s.published_at && s.recipient).map(s => s.id);
        if (!ids.length) return 'No drafts with an app user to send.';
        ok(await pc.from('payslips').update({ published_at: new Date().toISOString() }).in('id', ids));
        return `${ids.length} payslip(s) sent.`;
      };
      const exportList = () => {
        const rows = list.map(s => {
          const e = staff.find(x => x.employee_code === s.employee_code) || {};
          return [s.employee_code, s.employee_name, e.bank || '', e.iban || '', +s.gross, +s.total_deductions, +s.net, s.paid_at || ''];
        });
        const book = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([['ID', 'Name', 'Bank', 'IBAN', 'Gross', 'Deductions', 'Net', 'Paid on'], ...rows]), 'Payroll');
        XLSX.writeFile(book, `WOFL-payroll-${month}.xlsx`);
      };

      const editor = h('div', {});
      const editSlip = s => {
        if (s.paid_at) return editor.replaceChildren(h('div', { className: 'card' }, h('b', {}, `${s.employee_name}: paid on ${s.paid_at}`),
          h('div', { className: 'bar' }, confirmButton('Undo payment', async () => { ok(await pc.from('payslips').update({ paid_at: null }).eq('id', s.id)); }))));
        const [ll, lop] = field('Unpaid days (LOP)', 'number'), [el, extra] = field(EXTRA, 'number'), [cl, cut] = field(CUT, 'number'), [al, adv] = field(ADVANCE, 'number');
        lop.step = '0.5';
        lop.value = +s.lop_days || ''; extra.value = amount(s.earnings, EXTRA); cut.value = amount(s.deductions, CUT); adv.value = amount(s.deductions, ADVANCE);
        const put = (lines, label, v) => [...lines.filter(l => l.label !== label), ...(+v ? [{ label, amount: +v }] : [])];
        editor.replaceChildren(h('div', { className: 'card' }, h('b', {}, s.employee_name), h('div', { className: 'grid' }, ll, el, cl, al),
          h('div', { className: 'bar' }, button('Save', () => run(async () => {
            ok(await pc.from('payslips').update({ lop_days: +lop.value || 0, earnings: put(s.earnings, EXTRA, extra.value),
              deductions: put(put(s.deductions, CUT, cut.value), ADVANCE, adv.value) }).eq('id', s.id));
          }), true), confirmButton('Delete payslip', async () => { ok(await pc.from('payslips').delete().eq('id', s.id)); }))));
        editor.scrollIntoView({ block: 'nearest' });
      };

      const person = h('div', {});
      const editPerson = e => {
        const specs = [['employee_code', 'Employee ID'], ['employee_name', 'Name'], ['designation', 'Designation'], ['join_date', 'Join date', 'date'],
          ...PAY.map(([k, l]) => [k, l, 'number']), ['advance_total', 'Advances given (total to date)', 'number'], ['advance_monthly', 'Recover per month', 'number'],
          ['bank', 'Bank'], ['iban', 'IBAN'], ['phone', 'Phone', 'tel'], ['email', 'Email', 'email']];
        const made = specs.map(([k, l, t]) => { const [el, i] = field(l, t); i.value = e[k] ?? ''; return [k, el, i, t]; });
        const [ul, user] = field('App user (receives payslip)', '', []), [sl, state] = field('Status', '', ['Active', 'Inactive']);
        user.add(new Option('—', '')); users.forEach(u => user.add(new Option(u.email, u.user_id)));
        user.value = e.recipient || ''; state.value = e.active === false ? 'Inactive' : 'Active';
        if (e.id) made[0][2].readOnly = true;
        person.replaceChildren(h('div', { className: 'card' }, h('div', { className: 'grid' }, made.map(x => x[1]), ul, sl),
          h('div', { className: 'bar' }, button('Save employee', () => run(async () => {
            const row = Object.fromEntries(made.map(([k, , i, t]) => [k, t === 'number' ? +i.value || 0 : i.value.trim() || null]));
            row.employee_code = (row.employee_code || '').toUpperCase(); row.recipient = user.value || null; row.active = state.value === 'Active';
            if (!row.employee_code || !row.employee_name) throw new Error('Type the employee ID and name.');
            ok(await (e.id ? pc.from('pay_employees').update(row).eq('id', e.id) : pc.from('pay_employees').insert(row)));
          }), true))));
        person.scrollIntoView({ block: 'nearest' });
      };
      const importStaff = async () => {
        const have = new Set(staff.map(e => e.employee_code));
        const last = [...new Map(slips.map(s => [s.employee_code, s])).values()].filter(s => !have.has(s.employee_code));
        if (!last.length) return 'No new employees in past payslips.';
        ok(await pc.from('pay_employees').insert(last.map(s => ({
          employee_code: s.employee_code, employee_name: s.employee_name, designation: s.designation, recipient: s.recipient,
          ...Object.fromEntries(PAY.map(([k, label]) => [k, +amount(s.earnings, label) || 0]))
        }))));
        return `${last.length} employee(s) added. Check their salaries.`;
      };

      const show = () => run(async () => ' ');
      const head = h('div', {}, h('h3', {}, 'Payroll'),
        h('div', { className: 'bar' }, ['Pay run', 'Employees'].map(v => button(v, () => { view = v; who = ''; show(); }, v === view))));
      const salary = e => money(PAY.reduce((t, [k]) => t + cents(e[k]), 0) / 100);

      // one employee's profile
      const emp = view === 'Employees' && staff.find(e => e.employee_code === who);
      if (emp) {
        const mine = slips.filter(s => s.employee_code === who).reverse();
        const d = emp.join_date, served = d ? Math.max(0, +today().slice(0, 4) - +d.slice(0, 4) - (yearsOn(d, +today().slice(0, 4) - +d.slice(0, 4)) > today() ? 1 : 0)) : 0;
        const facts = [['Employee ID', emp.employee_code], ['Status', emp.active ? 'Active' : 'Inactive'], ['Designation', emp.designation],
          ['Joining date', d && nice(d)], ['Completed years', d && served], ...PAY.map(([k, label]) => [label, +emp[k] ? money(emp[k]) : '']),
          ['Monthly salary', salary(emp)], ['Advance due', money(due(emp))], ['Bank', emp.bank], ['IBAN', emp.iban], ['Phone', emp.phone], ['Email', emp.email]];
        const cycles = d ? Array.from({ length: served + 1 }, (_, i) => ({ n: i + 1, day: yearsOn(d, i + 1) })).reverse() : [];
        const setCycles = n => run(async () => { ok(await pc.from('pay_employees').update({ cycles_done: n }).eq('id', emp.id)); });
        return box.replaceChildren(head,
          h('div', { className: 'bar' }, button('Back to employees', () => { who = ''; show(); }), button('Edit profile', () => editPerson(emp), true)), msg,
          h('div', { className: 'card' }, h('h3', {}, emp.employee_name), h('div', { className: 'grid' }, facts.map(([k, v]) => h('label', {}, k, h('b', {}, String(v || v === 0 ? v : 'Not entered')))))),
          person,
          h('h3', {}, 'Leave cycles'),
          d ? table([['Year', c => c.n], ['Due date', c => nice(c.day)], ['Status', c => c.n <= emp.cycles_done ? 'Done' : c.day <= today() ? 'Due' : 'Upcoming'],
            ['', c => c.n === emp.cycles_done + 1 && c.day <= today() ? button('Mark done', () => setCycles(c.n)) : c.n === emp.cycles_done ? button('Undo', () => setCycles(c.n - 1)) : '']], cycles)
            : h('p', {}, 'Enter the joining date to see leave cycles.'),
          h('h3', {}, 'Payslips'),
          mine.length ? table([['Month', s => nice(s.period).slice(3)], ['Gross', s => money(s.gross), 1], ['Deductions', s => money(s.total_deductions), 1], ['Net', s => money(s.net), 1], ['Status', s => s.paid_at ? 'Paid' : 'Draft']], mine) : h('p', {}, 'No payslips yet.'));
      }

      if (view === 'Employees') {
        const count = on => staff.filter(e => e.active === on).length;
        const list_ = h('div', {});
        const draw = () => list_.replaceChildren(table([['Name', e => e.employee_name], ['ID', e => e.employee_code], ['Joining date', e => e.join_date ? nice(e.join_date) : 'Not entered'],
          ['Monthly salary', salary, 1], ['Status', e => e.active ? 'Active' : 'Inactive']],
          staff.filter(e => e.active === (filter === 'Active') && `${e.employee_name} ${e.employee_code}`.toLowerCase().includes(search.toLowerCase())),
          e => { who = e.employee_code; show(); }));
        const find = h('input', { type: 'search', placeholder: 'Search employees', value: search, oninput: () => { search = find.value; draw(); } });
        draw();
        return box.replaceChildren(head,
          h('div', { className: 'bar' }, ['Active', 'Inactive'].map(f => button(`${f} (${count(f === 'Active')})`, () => { filter = f; show(); }, f === filter)),
            button('+ Add employee', () => editPerson({})), button('Add from past payslips', () => run(importStaff))),
          msg, person, find, list_);
      }

      const pick = h('input', { type: 'month', value: month, onchange: () => { if (pick.value) { month = pick.value; run(async () => ' '); } } });
      const [pl, paidOn] = field('Payment date', 'date'); paidOn.value = today();
      return box.replaceChildren(head,
        h('div', { className: 'card' }, h('div', { className: 'grid' }, h('label', {}, 'Pay month', pick), pl),
          h('p', {}, `${list.length} payslip(s). Gross ${total(list, 'gross')}, deductions ${total(list, 'total_deductions')}, net AED ${total(list, 'net')}. Still to pay AED ${total(unpaid, 'net')}.`),
          h('div', { className: 'bar' }, button('Create pay run', () => run(createRun), true), confirmButton('Send to staff', send),
            confirmButton('Record payment', async () => {
              if (!unpaid.length || !paidOn.value) return 'Nothing to pay.';
              ok(await pc.from('payslips').update({ paid_at: paidOn.value }).in('id', unpaid.map(s => s.id)));
            }), button('Bank list (Excel)', exportList)), msg),
        editor,
        list.length ? table([['Employee', s => s.employee_name], ['Gross', s => money(s.gross), 1], ['LOP days', s => +s.lop_days || '', 1], ['Deductions', s => money(s.total_deductions), 1], ['Net', s => money(s.net), 1],
          ['Status', s => s.paid_at ? 'Paid' : s.published_at ? 'Sent' : 'Draft']], list, editSlip) : h('p', {}, 'No pay run for this month yet.'));
    }
    load().catch(e => box.replaceChildren(h('p', { className: 'msg' }, `Payroll could not open: ${e.message}. Sign in on the Admin page, and run supabase/phase16.sql once.`)));
    return [box];
  };
})();
