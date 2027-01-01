/* Cash Desk -> Payroll: employees, monthly pay run, send, payment, bank list and end of service. */
(() => {
  let firmFilter = '', month = '', view = 'Pay run', runType = 'Salary', provMonth = '', who = '', eosWho = '', filter = 'Active', search = '';
  const nice = d => new Date(d + 'T00:00').toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
  const yearsOn = (d, n) => `${+d.slice(0, 4) + n}${d.slice(4) === '-02-29' ? '-02-28' : d.slice(4)}`;
  const PAY = [['basic', 'Basic salary'], ['housing', 'Housing allowance'], ['transport', 'Transport allowance'], ['other', 'Other allowance']];
  // [number column, expiry column, name]
  const DOCS = [['labour_card_no', 'labour_card_expiry', 'Labour card'], ['passport_no', 'passport_expiry', 'Passport'], ['eid_no', 'eid_expiry', 'Emirates ID'], [null, 'visa_expiry', 'Visa']];
  const EXTRA = 'Bonus / adjustment', CUT = 'Other deduction';
  const HELD = ['Leave salary', 'Air ticket'];
  const cents = n => Math.round((+n || 0) * 100);
  const amount = (list, label) => (list.find(l => l.label === label) || {}).amount || '';
  const choice = (h, label, options) => {
    const select = document.createElement('select');
    options.forEach(([value, text]) => select.add(new Option(text, value)));
    select.setAttribute('aria-label', label);
    return [h('label', {}, label, select), select];
  };

  // the fixed monthly lines of a payslip, with the changed ones replaced; bonus, leave and the rest are kept
  const withPay = (earnings, changes) => {
    const fixed = PAY.map(([k, label]) => ({ label, amount: k in changes ? changes[k] : +amount(earnings, label) || 0 })).filter(l => l.amount);
    return [...fixed, ...earnings.filter(l => !PAY.some(p => p[1] === l.label))];
  };

  window.WoflPayroll = ({ h, ok, field, money, today, pc, desk }) => {
    month = month || today().slice(0, 7);
    let staff = [], slips = [], users = [], leave = [], employers = [], employersReady = false, provisions = null, note = '',
      schedules = [], receipts = [], skips = [], ready = false, lines = [], batched = false;
    const box = h('div', { className: 'payroll' }, h('p', {}, 'Loading…'));
    const msg = h('p', { className: 'pr-note', role: 'status' });
    const read = async (name, order) => {
      const out = [];
      for (let from = 0; ; from += 1000) {
        const rows = ok(await pc.from(name).select('*').order(order).order('id').range(from, from + 999));
        out.push(...rows); if (rows.length < 1000) return out;
      }
    };
    const load = async ({ backgroundSync = false } = {}) => {
      const [people, firms, paymentSetup, paying] = await Promise.all([
        Promise.all([read('pay_employees', 'employee_name'), read('payslips', 'period'), read('pay_leave', 'year_no'),
          pc.from('profiles').select('user_id,email').eq('approved', true).then(ok)]),
        pc.from('pay_employers').select('*').order('name'),
        Promise.all(['pay_schedules', 'pay_receipts', 'pay_skips'].map(t => pc.from(t).select('*'))),
        read('pay_lines', 'created_at').catch(() => null)
      ]);
      [staff, slips, leave, users] = people;
      employersReady = !firms.error; employers = firms.data || [];
      ready = paymentSetup.every(r => !r.error);
      [schedules, receipts, skips] = paymentSetup.map(r => r.data || []);
      batched = !!paying; lines = paying || [];
      render();
      if (backgroundSync) void syncAccounts().then(render);
      else { await syncAccounts(); render(); }
    };
    // Cash Desk settings are read fresh before writing, so another screen's change is not overwritten
    const deskSetup = async () => Object.fromEntries(ok(await desk.sb.from('cd_setup').select('*')).map(r => [r.key, r.value]));
    const paidOut = pv => window.WoflProvision.paid(slips, pv.opening.day);
    // Reconcile accounts after Payroll has rendered. One setup read and one Cash Desk refresh
    // replace three serial setup reads and as many as three full reloads.
    async function syncAccounts() {
      if (!desk) return;
      let changed = false;
      try {
        const setup = await deskSetup();
        provisions = setup.provisions || null;
        if (provisions?.opening) {
          const paid = paidOut(provisions);
          const key = list => JSON.stringify(list.map(r => [r.id, r.day, r.leave, r.ticket]));
          if (key(paid) !== key(provisions.paid || [])) {
            provisions = { ...provisions, paid };
            await desk.saveSetup('provisions', provisions);
            changed = true;
          }
        }
        if (ready) {
          const recovered = window.WoflLoans.recovered(schedules, slips, receipts);
          const key = list => JSON.stringify(list.map(r => [r.key, r.day, r.amount]));
          if (key(recovered) !== key(setup.loan_recoveries || [])) {
            await desk.saveSetup('loan_recoveries', recovered);
            changed = true;
          }
        }
        // Never without payment lines: an empty list would read as "everything was undone".
        if (batched) {
          const saved = setup.salary_plan || {}, accounts = (setup.accounts || []).map(a => a.name);
          const account = saved.cashAccount || accounts.find(a => /cash/i.test(a));
          const type = (setup.types || []).map(t => t.name).find(n => /payroll|salar/i.test(n)) || 'Payroll / WPS';
          const bankOf = () => desk.sb.from('cd_bank'), planOf = () => desk.sb.from('cd_plan');
          const todo = window.WoflPlan.cashEntries({ lines, slips, account, type, since: '2026-12-30',
            batchOf: (m, code) => window.WoflPlan.forMonth(saved, m).batch[code],
            existing: ok(await bankOf().select('id,notes,ref,money_out,day').like('notes', '%Payroll line %')) });
          if (todo.insert.length && !account) throw new Error('choose the cash account on the Batch plan screen.');
          if (todo.link.length || todo.remove.length || todo.insert.length) {
            for (const x of todo.link) ok(await bankOf().update({ ref: x.ref }).eq('id', x.id));
            if (todo.remove.length) ok(await bankOf().delete().in('id', todo.remove));
            if (todo.insert.length) {
              const planned = ok(await planOf().select('*').like('ref', 'PAY-%'));
              ok(await bankOf().insert(todo.insert.map(e => ({ ...e, plan_id: planned.find(p => p.ref === e.ref)?.id || null }))));
            }
            changed = true;
          }
        }
      } catch (e) { note = `Accounts were not updated: ${e.message}`; }
      if (changed) {
        try { await desk.reload(); }
        catch (e) { note = `Accounts were not updated: ${e.message}`; }
      }
    }
    async function ensureLoanAccount() {
      if (!desk) return;
      const setup = await deskSetup();
      if ((setup.categories || []).includes('Employee loans')) return;
      await desk.saveSetup('account_info', { ...setup.account_info, 'Employee loans': { ...setup.account_info?.['Employee loans'], type: 'Other Current Asset' } });
      await desk.saveSetup('categories', [...(setup.categories || []), 'Employee loans']);
      await desk.reload();
    }
    const run = async job => {
      msg.textContent = 'Working…';
      try { note = await job() || 'Saved.'; await load(); }
      catch (e) { msg.textContent = e.message; }
    };
    const go = change => { change(); note = ''; render(); };
    const button = (text, onclick, kind = '') => h('button', { type: 'button', className: kind, onclick }, text);
    const confirmButton = (text, job, kind = '') => button(text, e => {
      if (e.target.textContent === text) e.target.textContent = 'Tap again to confirm'; else run(job);
    }, kind);
    const sumOf = (rows, key) => rows.reduce((t, r) => t + cents(r[key]), 0) / 100;
    const salaryOf = e => PAY.reduce((t, [k]) => t + cents(e[k]), 0) / 100;
    const due = e => sumOf(schedules.filter(s => s.employee_code === e.employee_code && window.WoflLoans.isLoan(s))
      .map(s => ({ n: Math.max(0, window.WoflLoans.state(s, slips, receipts, today().slice(0, 7)).balance) })), 'n');
    const employerOf = id => employers.find(c => c.id === id);
    const monthName = m => new Date(m + '-01T00:00').toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });

    // building blocks
    const badge = text => h('span', { className: 'pr-badge ' + text.toLowerCase() }, text);
    const person = (name, sub) => h('div', { className: 'pr-person' },
      h('span', { className: 'pr-avatar', ariaHidden: 'true' }, name.split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase()),
      h('div', {}, h('b', {}, name), h('small', {}, sub || '')));
    const grid = (cols, rows, pick, foot) => h('div', { className: 'pr-table' }, h('table', {},
      h('thead', {}, h('tr', {}, cols.map(c => h('th', { className: c[2] ? 'n' : '' }, c[0])))),
      h('tbody', {}, rows.map(r => {
        const tr = h('tr', {}, cols.map(c => h('td', { className: c[2] ? 'n' : '' }, c[1](r))));
        cols.forEach((c, i) => tr.children[i].setAttribute('data-label', c[0]));
        if (pick) { tr.tabIndex = 0; tr.className = 'pick-row'; tr.onclick = () => pick(r); tr.onkeydown = e => { if (e.key === 'Enter') pick(r); }; }
        return tr;
      })),
      foot ? h('tfoot', {}, h('tr', {}, foot.map((v, i) => h('td', { className: cols[i][2] ? 'n' : '' }, v)))) : ''));
    const stat = (label, value, hint) => h('div', { className: 'pr-stat' }, h('span', {}, label), h('b', {}, value), h('small', {}, hint));
    const section = (title, ...body) => h('section', { className: 'pr-section' }, h('h3', {}, title), body);
    const facts = list => h('dl', {}, list.map(([k, v]) => h('div', {}, h('dt', {}, k), h('dd', {}, v || '—'))));
    const empty = (text, action) => h('div', { className: 'pr-empty' }, h('p', {}, text), action || '');

    // side panel for editing
    function drawer(title, body, actions) {
      const close = () => go(() => {});
      const shade = h('div', { className: 'pr-shade', onclick: e => { if (e.target === shade) close(); } },
        h('div', { className: 'pr-drawer', role: 'dialog', ariaLabel: title },
          h('header', {}, h('h3', {}, title), button('Close', close)), h('div', { className: 'pr-body' }, body, msg), h('footer', {}, actions)));
      msg.textContent = ''; box.append(shade);
    }
    const inputs = specs => specs.map(([k, label, type, value]) => { const [el, i] = field(label, type); if (type === 'number') i.step = '0.01'; i.value = value ?? ''; return [k, el, i, type]; });
    const group = (title, items) => h('fieldset', {}, h('legend', {}, title), items.flat());

    // a batch line that covered everything left on a payslip follows the new net pay
    async function keepBatch(s, save) {
      const open = lines.filter(l => l.payslip_id === s.id && !l.paid_at);
      if (open.length !== 1 || window.WoflBatches.state(s, lines).free > 0) return save();
      const [line] = open;
      ok(await pc.from('pay_lines').delete().eq('id', line.id));
      try { await save(); }
      finally {
        const net = ok(await pc.from('payslips').select('net').eq('id', s.id).single()).net;
        const paid = lines.filter(l => l.payslip_id === s.id && l.paid_at).reduce((t, l) => t + cents(l.amount), 0);
        const left = (cents(net) - paid) / 100;
        if (left > 0) ok(await pc.from('pay_lines').insert({ payslip_id: s.id, batch: line.batch, method: line.method, amount: left }));
      }
    }
    // unpaid salary payslips of one person, from a month onwards, take the changed components
    async function followPay(code, changes, from, except) {
      if (!Object.keys(changes).length) return;
      for (const x of slips.filter(x => x.employee_code === code && x.id !== except && !x.paid_at && (x.run || 'Salary') === 'Salary' && x.period >= from)) {
        await keepBatch(x, async () => {
          ok(await pc.from('payslips').update({ earnings: withPay(x.earnings, changes) }).eq('id', x.id));
          if (ready) ok(await pc.rpc('pay_apply', { p_slip: x.id }));
        });
      }
    }
    const thisMonth = () => today().slice(0, 7) + '-01';

    function editSlip(s) {
      if (s.paid_at) return drawer(s.employee_name, facts([['Status', 'Paid on ' + s.paid_at], ['Gross', money(s.gross)],
        ...s.earnings.map(l => [l.label, money(l.amount)]), ...s.deductions.map(l => [l.label, '- ' + money(l.amount)]), ['Net pay', 'AED ' + money(s.net)]]),
        lines.some(l => l.payslip_id === s.id) ? h('p', { className: 'pr-note' }, 'Paid by batch. To undo, use Undo on the batch.') : confirmButton('Undo payment', async () => { ok(await pc.from('payslips').update({ paid_at: null }).eq('id', s.id)); }));
      const made = inputs([['lop', 'Unpaid days (LOP)', 'number', +s.lop_days || ''], ['extra', EXTRA, 'number', amount(s.earnings, EXTRA)],
        ['cut', CUT, 'number', amount(s.deductions, CUT)]]);
      made[0][2].step = '0.5';
      const put = (lines, label, v) => [...lines.filter(l => l.label !== label), ...(+v ? [{ label, amount: +v }] : [])];
      const person = (s.run || 'Salary') === 'Salary' && staff.find(e => e.employee_code === s.employee_code);
      const fixed = person ? inputs(PAY.map(([k, label]) => [k, label, 'number', amount(s.earnings, label)])) : [];
      // scheduled lines: every schedule due this month, including one skipped here
      const mine = !ready || s.run === 'Separate' ? [] : schedules.filter(x => x.employee_code === s.employee_code && (s.deductions.some(l => l.schedule_id === x.id) || skips.some(k => k.schedule_id === x.id && k.period === s.period)));
      const taken = x => (s.deductions.find(l => l.schedule_id === x.id) || {}).amount || 0;
      const planned = inputs(mine.map(x => [x.id, `${x.title} this month`, 'number', taken(x)]));
      drawer(`${s.employee_name}, ${monthName(month)}`, [fixed.length ? group(s.period >= thisMonth() ? 'Monthly pay (also updates the employee profile)' : 'Monthly pay (this past month only)', fixed.map(x => x[1])) : '',
        group('Adjustments', made.map(x => x[1])),
        mine.length ? group('Loans and deductions (0 skips this month)', planned.map(x => x[1])) : '',
        section('This payslip', facts([...s.earnings.map(l => [l.label, money(l.amount)]), ...s.deductions.map(l => [l.label, '- ' + money(l.amount)]),
          ...(+s.lop_amount ? [['Unpaid days', '- ' + money(s.lop_amount)]] : []), ['Net pay', 'AED ' + money(s.net)]]))], [
        button('Save changes', () => run(async () => {
          const v = Object.fromEntries(made.map(([k, , i]) => [k, i.value]));
          const changes = Object.fromEntries(fixed.filter(([k, , i]) => cents(i.value) !== cents(amount(s.earnings, PAY.find(p => p[0] === k)[1]))).map(([k, , i]) => [k, +i.value || 0]));
          await keepBatch(s, async () => {
          ok(await pc.from('payslips').update({ lop_days: +v.lop || 0, earnings: put(Object.keys(changes).length ? withPay(s.earnings, changes) : s.earnings, EXTRA, v.extra),
            // scheduled lines come off first and are worked out again below, so a month with little or no pay still saves
            deductions: put(s.deductions.filter(l => !ready || !l.schedule_id), CUT, v.cut) }).eq('id', s.id));
          // only a changed figure is kept as this month's own amount
          for (const [id, , i] of planned) {
            if (+i.value === +taken({ id })) continue;
            ok(await pc.from('pay_skips').upsert({ schedule_id: id, period: s.period, amount: Math.max(0, +i.value || 0) }, { onConflict: 'schedule_id,period' }));
          }
          if (ready && s.run !== 'Separate') ok(await pc.rpc('pay_apply', { p_slip: s.id }));
          });
          if (s.period >= thisMonth() && Object.keys(changes).length) {
            ok(await pc.from('pay_employees').update(changes).eq('id', person.id));
            await followPay(s.employee_code, changes, s.period, s.id);
          }
        }), 'main'),
        s.earnings.some(l => HELD.includes(l.label)) && s.run !== 'Separate' ? confirmButton('Remove leave and ticket', async () => {
          ok(await pc.from('payslips').update({ earnings: s.earnings.filter(l => !HELD.includes(l.label)) }).eq('id', s.id)); }) : '',
        lines.some(l => l.payslip_id === s.id)
          ? h('p', { className: 'pr-note' }, 'This payslip has payment evidence. It cannot be deleted; reverse or correct the payment batch instead.')
          : confirmButton('Delete payslip', async () => { ok(await pc.from('payslips').delete().eq('id', s.id)); })]);
    }

    // the saved list (common titles until one is saved), plus anything an employee already holds
    const COMMON = ['Manager', 'Supervisor', 'Finance Manager', 'Chef', 'Baker', 'Kitchen Helper', 'Barista', 'Cashier', 'Waiter', 'Waitress', 'Cleaner', 'Driver'];
    let savedTitles = null;
    const titleList = () => [...new Set([...(savedTitles || COMMON), ...staff.map(e => e.designation).filter(Boolean)])].sort((a, b) => a.localeCompare(b));
    const titles = () => h('datalist', { id: 'pr-titles' }, titleList().map(value => h('option', { value })));
    const readTitles = async () => { savedTitles = (await deskSetup()).designations || null; };

    function designations() {
      const same = (a, b) => a.toLowerCase() === b.toLowerCase();
      const clean = input => input.value.trim().replace(/\s+/g, ' ');
      // from '' adds; to '' deletes; renaming to an existing title merges the two
      const change = async (from, to) => {
        await run(async () => {
          await readTitles();
          const next = [...new Set([...titleList().filter(t => t !== from), ...(to ? [to] : [])])];
          if (from) for (const e of staff.filter(x => x.designation === from)) {
            ok(await pc.from('pay_employees').update({ designation: to || null }).eq('id', e.id));
            // unpaid payslips follow; paid ones stay as they were issued
            ok(await pc.from('payslips').update({ designation: to || null }).eq('employee_code', e.employee_code).is('paid_at', null));
          }
          await desk.saveSetup('designations', next);
          savedTitles = next;
          return !from ? `${to} added.` : to ? `${from} changed to ${to}.` : `${from} deleted.`;
        });
        designations();
      };
      const fresh = h('input', { type: 'text', placeholder: 'New designation', ariaLabel: 'New designation' });
      const add = () => {
        const name = clean(fresh);
        if (name && !titleList().some(t => same(t, name))) change('', name);
        else fresh.setCustomValidity(name ? 'Already in the list.' : 'Type a name.'), fresh.reportValidity();
      };
      fresh.oninput = () => fresh.setCustomValidity('');
      fresh.onkeydown = e => { if (e.key === 'Enter') add(); };
      drawer('Designations', [h('div', { className: 'pr-title-row' }, fresh, button('Add', add, 'main')),
        ...titleList().map(title => {
          const held = staff.filter(e => e.designation === title).length;
          const input = h('input', { type: 'text', value: title, ariaLabel: `Designation ${title}` });
          return h('div', { className: 'pr-title-row' }, input, h('small', {}, held ? `${held} employee(s)` : 'Not used'),
            button('Save', () => { const to = clean(input); if (to && to !== title) change(title, titleList().find(t => t !== title && same(t, to)) || to); }),
            button('Delete', e => {
              if (e.target.textContent === 'Confirm') change(title, ''); else e.target.textContent = 'Confirm';
            }));
        })], '');
    }

    // false until phase24.sql has been run
    const hasManagers = () => staff.some(e => 'reports_to' in e);

    function editDesignations() {
      const rows = staff.filter(e => e.active).map(e => {
        const [el, input] = field('Job title', 'text');
        input.value = e.designation || ''; input.setAttribute('list', 'pr-titles');
        if (!hasManagers()) return { e, input, nodes: [el] };
        const [ml, boss] = field('Reports to', '', []);
        boss.add(new Option('Nobody (top of the chart)', ''));
        staff.filter(x => x.active && x.employee_code !== e.employee_code).forEach(x => boss.add(new Option(x.employee_name, x.employee_code)));
        boss.value = e.reports_to || '';
        return { e, input, boss, nodes: [el, ml] };
      });
      drawer('Titles and managers', [titles(), ...rows.map(r => group(r.e.employee_name, r.nodes))], button('Save', () => run(async () => {
        const bossOf = r => r.boss ? r.boss.value : '';
        if (window.WoflOrg.tree(rows.map(r => ({ ...r.e, reports_to: bossOf(r) }))).loop.length) throw new Error('Some people report to each other in a circle. Check the Reports to choices.');
        const changed = rows.filter(r => r.input.value.trim() !== (r.e.designation || '') || (r.boss && r.boss.value !== (r.e.reports_to || '')));
        for (const { e, input, boss } of changed) {
          const designation = input.value.trim() || null;
          ok(await pc.from('pay_employees').update({ designation, ...(boss ? { reports_to: boss.value || null } : {}) }).eq('id', e.id));
          // unpaid payslips follow; paid ones stay as they were issued
          ok(await pc.from('payslips').update({ designation }).eq('employee_code', e.employee_code).is('paid_at', null));
        }
        return `${changed.length} employee(s) saved.`;
      }), 'main'));
    }

    // bank and routing code fill each other in, from the WPS routing code list
    function bankPair(bankName, routing, codeLabel) {
      const B = window.WoflBanks;
      const [bl, bank] = field('Bank or exchange', '', []), [cl, code] = field(codeLabel, 'text');
      const hint = h('small', {});
      bank.add(new Option('Not set', '')); B.list.forEach(([, n]) => bank.add(new Option(n, n)));
      code.value = routing || '';
      const known = B.name(routing) || B.name(B.code(bankName));
      // a name typed before the list existed is kept until another is chosen
      if (!known && bankName) bank.add(new Option(bankName, bankName));
      bank.value = known || bankName || '';
      if (!code.value) code.value = B.code(bank.value);
      const check = () => { hint.textContent = code.value.trim() && !B.name(code.value) ? 'This code is not in the WPS bank list.' : ''; };
      bank.onchange = () => { code.value = B.code(bank.value); check(); };
      code.oninput = () => { bank.value = B.name(code.value); check(); };
      cl.append(hint); check();
      return { bank, code, fields: [bl, cl] };
    }

    function editPerson(e) {
      const of = list => inputs(list.map(([k, l, t = 'text']) => [k, l, t, e[k]]));
      const job = of([['employee_code', 'Employee ID'], ['employee_name', 'Full name'], ['designation', 'Designation'], ['join_date', 'Joining date', 'date']]);
      const pay = of(PAY.map(([k, l]) => [k, l, 'number']));
      const pair = bankPair(e.bank, e.routing_code, 'Bank routing code (9 digits)');
      const contact = of([['iban', 'IBAN or salary card number'], ['mol_id', 'MOHRE person ID (14 digits)'], ['phone', 'Phone', 'tel'], ['email', 'Email', 'email']]);
      const [ul, user] = field('App user (receives payslip)', '', []), [sl, state] = field('Status', '', ['Active', 'Inactive']);
      const erpBranches = (desk?.branches?.() || []).filter(b => b.active !== false);
      const branches = erpBranches.length ? erpBranches.map(b => b.name) : (desk?.setup?.()?.branches || []);
      const [brl, branch] = field('Cost branch', '', ['', ...branches]);
      user.add(new Option('—', '')); users.forEach(u => user.add(new Option(u.email, u.user_id)));
      user.value = e.recipient || ''; state.value = e.active === false ? 'Inactive' : 'Active';
      const [fl, firm] = field('Employer (MOL ID)', '', []);
      firm.add(new Option('Not set', '')); employers.forEach(c => firm.add(new Option(`${c.name} (${c.employer_id})`, c.id)));
      firm.value = e.employer || '';
      branch.value = erpBranches.find(b => String(b.id) === String(e.erp_branch_id))?.name || e.branch || '';
      if (e.id) job[0][2].readOnly = true;
      job[2][2].setAttribute('list', 'pr-titles');
      const docs = of([...DOCS.flatMap(([no, expiry, label]) => [...(no ? [[no, `${label} number`]] : []), [expiry, `${label} expiry`, 'date']]), ['ticket_amount', 'Air ticket a year (estimate, AED)', 'number']]);
      drawer(e.id ? 'Edit profile' : 'New employee', [titles(), group('Employment', [job.map(x => x[1]), employersReady ? fl : '', brl, sl]), group('Documents and ticket', docs.map(x => x[1])), group('Monthly pay (AED)', pay.map(x => x[1])), group('Bank and contact', [pair.fields, contact.map(x => x[1]), ul])],
        button('Save employee', () => run(async () => {
          const row = Object.fromEntries([...job, ...pay, ...contact, ...docs].map(([k, , i, t]) => [k, t === 'number' ? +i.value || 0 : i.value.trim() || null]));
          row.employee_code = (row.employee_code || '').toUpperCase(); row.recipient = user.value || null; row.active = state.value === 'Active';
          row.bank = pair.bank.value || null; row.routing_code = pair.code.value.trim() || null;
          row.branch = branch.value || null;
          row.erp_branch_id = erpBranches.find(b => String(b.name).trim().toLowerCase() === String(branch.value).trim().toLowerCase())?.id || null;
          if (employersReady) row.employer = firm.value || null;
          if (!row.employee_code || !row.employee_name) throw new Error('Type the employee ID and name.');
          ok(await (e.id ? pc.from('pay_employees').update(row).eq('id', e.id) : pc.from('pay_employees').insert(row)));
          if (e.id) await followPay(e.employee_code, Object.fromEntries(PAY.filter(([k]) => cents(row[k]) !== cents(e[k])).map(([k]) => [k, row[k]])), thisMonth());
        }), 'main'));
    }

    // one company registration (MOL ID) with MOHRE: its details and who is employed under it
    function editEmployer(c = {}) {
      const made = inputs([['name', 'Name (as you call this company)', 'text', c.name], ['employer_id', 'MOL ID (MOHRE establishment number)', 'text', c.employer_id],
        ['iban', 'Company IBAN that salaries are paid from', 'text', c.iban]]);
      const pair = bankPair('', c.routing_code, 'Bank routing code of this company (9 digits)');
      const mine = staff.filter(e => e.active || (c.id && e.employer === c.id)).map(e => {
        const tick = h('input', { type: 'checkbox', checked: !!c.id && e.employer === c.id });
        const other = e.employer !== c.id && employerOf(e.employer);
        return { e, tick, row: h('label', { className: 'pick' }, tick, h('span', {}, `${e.employee_name} (${e.employee_code})`, other ? h('small', {}, `Now under ${other.name}`) : '')) };
      });
      const shown = () => mine.filter(x => !x.row.hidden);
      const find = h('input', { type: 'search', placeholder: 'Search name or ID', oninput: () => {
        mine.forEach(x => { x.row.hidden = !`${x.e.employee_name} ${x.e.employee_code}`.toLowerCase().includes(find.value.toLowerCase()); }); } });
      drawer(c.id ? c.name : 'New employer', [group('Company', [made.map(x => x[1]), pair.fields]),
        group('Employees under this MOL ID', [h('div', { className: 'pr-toolbar pr-ticks' }, find, button('Tick all shown', () => shown().forEach(x => { x.tick.checked = true; })),
          button('Untick all shown', () => shown().forEach(x => { x.tick.checked = false; }))), mine.map(x => x.row)])], [
        button('Save employer', () => run(async () => {
          const v = Object.fromEntries(made.map(([k, , i]) => [k, i.value.trim()]));
          const number = v.employer_id.replace(/[\s-]/g, ''), routing = pair.code.value.replace(/[\s-]/g, '');
          if (!v.name) throw new Error('Type a name for this employer.');
          if (!/^\d{1,13}$/.test(number) || !+number) throw new Error('The MOL ID is a number of up to 13 digits.');
          if (routing && !/^\d{9}$/.test(routing)) throw new Error('The bank routing code is 9 digits.');
          const iban = v.iban.replace(/[\s-]/g, '').toUpperCase();
          if (iban && !window.WoflSif.ibanOk(iban)) throw new Error('The company IBAN is wrong. It is AE followed by 21 digits.');
          const row = { name: v.name, employer_id: number.padStart(13, '0'), routing_code: routing || null, iban: iban || null };
          if (employers.some(x => x.id !== c.id && x.employer_id === row.employer_id)) throw new Error('That MOL ID is already set up.');
          const id = c.id ? (ok(await pc.from('pay_employers').update(row).eq('id', c.id)), c.id) : ok(await pc.from('pay_employers').insert(row).select('id').single()).id;
          const add = mine.filter(x => x.tick.checked && x.e.employer !== id).map(x => x.e.id);
          const drop = mine.filter(x => !x.tick.checked && c.id && x.e.employer === c.id).map(x => x.e.id);
          if (add.length) ok(await pc.from('pay_employees').update({ employer: id }).in('id', add));
          if (drop.length) ok(await pc.from('pay_employees').update({ employer: null }).in('id', drop));
        }), 'main'),
        c.id && !staff.some(e => e.employer === c.id) && !slips.some(s => s.employer === c.id) ? confirmButton('Delete employer', async () => { ok(await pc.from('pay_employers').delete().eq('id', c.id)); }) : '']);
    }
    const employerTable = () => employers.length ? grid([['Employer', c => person(c.name, c.employer_id)], ['Bank', c => window.WoflBanks.name(c.routing_code) || c.routing_code || h('span', { className: 'pr-badge due' }, 'Missing')],
      ['Active employees', c => String(staff.filter(e => e.active && e.employer === c.id).length), 1]], employers, c => { go(() => {}); editEmployer(c); }) : empty('No employers yet. Add one for each MOL ID.');
    function employerList() {
      if (!employersReady) { msg.textContent = 'Run supabase/phase22.sql first.'; return; }
      drawer('Employers (MOL IDs)', [employerTable()], button('+ Add employer', () => { go(() => {}); editEmployer(); }, 'main'));
    }

    // WPS salary files: one per MOL ID, with who is in each and who is left out
    function sifPanel(list) {
      if (!employersReady) { msg.textContent = 'Run supabase/phase22.sql first.'; return; }
      // unticked employees are left out, for example when their salary has already been sent
      const left = new Set();
      const split = () => window.WoflSif.split({ employers, month, slips: list.filter(s => !left.has(s.employee_code)), staff });
      const download = id => {
        const f = split().files.find(x => x.employer.id === id);
        // octet-stream keeps the .SIF ending; a text type can get .txt added on phones
        const url = URL.createObjectURL(new Blob([f.text], { type: 'application/octet-stream' }));
        Object.assign(document.createElement('a'), { href: url, download: f.name }).click();
        setTimeout(() => URL.revokeObjectURL(url), 60000);
        msg.textContent = `Created ${f.name} for ${f.employer.name}`;
      };
      const all = window.WoflSif.split({ employers, month, slips: list, staff });
      const fileBox = first => {
        const { employer } = first, holder = h('div', {});
        const missing = window.WoflSif.employerProblems(employer);
        const show = () => {
          const f = split().files.find(x => x.employer.id === employer.id) || { included: [], total: 0 };
          holder.replaceChildren(h('p', {}, `MOL ID ${employer.employer_id}. `, h('b', {}, `${f.included.length} employee(s), AED ${money(f.total)}`)),
            !missing.length && f.included.length ? button(`Download ${employer.name} file`, () => download(employer.id), 'main') : '');
        };
        show();
        return section(employer.name, holder,
          missing.length ? h('p', { className: 'pr-note' }, 'Still needed: ' + missing.join(', ')) : '',
          h('div', {}, first.included.map(x => {
            const tick = h('input', { type: 'checkbox', checked: true });
            tick.onchange = () => { if (tick.checked) left.delete(x.code); else left.add(x.code); show(); };
            const paid = (list.find(s => s.employee_code === x.code) || {}).paid_at;
            return h('label', { className: 'pick' }, tick, h('span', {}, `${x.name}, AED ${money(x.net)}`, paid ? h('small', {}, `Marked paid on ${paid}`) : ''));
          })),
          first.skipped.length ? h('div', {}, h('p', { className: 'pr-note' }, `${first.skipped.length} left out. Fix their profile, or pay them another way:`),
            h('ul', {}, first.skipped.map(x => h('li', {}, `${x.name} (${x.code}): ${x.why}`)))) : '');
      };
      drawer(`WPS SIF files, ${monthName(month)}`, [
        all.unassigned.length ? section(`${all.unassigned.length} not in any file: no employer set`, h('ul', {}, all.unassigned.map(x => h('li', {}, `${x.name} (${x.code})`)))) : '',
        all.files.length ? h('p', {}, 'Untick anyone who has already been paid for this month.') : '',
        ...all.files.map(fileBox),
        all.cash.length ? section(`Paid in cash: AED ${money(sumOf(all.cash, 'net'))}`, h('ul', {}, all.cash.map(x => h('li', {}, `${x.name}, AED ${money(x.net)}`)))) : '',
        all.files.length ? '' : empty('No employee in this run has an employer set.')], button('Employers (MOL IDs)', () => { go(() => {}); employerList(); }));
    }

    const slipOf = r => slips.find(s => s.id === r.payslip_id);
    // a year that only exists on screen is saved first, with any earlier unsaved years so they stay owed
    async function saveVirtual(r) {
      if (r.id) return r.id;
      const e = staff.find(x => x.employee_code === r.employee_code);
      const years = (ledgerOf(e)?.years || []).filter(y => !y.id && y.due_date <= r.due_date);
      const rows = years.map(y => ({ employee_code: r.employee_code, kind: 'Leave salary', year_no: y.year_no, due_date: y.due_date, status: y.running ? 'Upcoming' : 'Pending' }));
      const saved = ok(await pc.from('pay_leave').insert(rows).select('id,year_no'));
      return saved.find(x => x.year_no === r.year_no).id;
    }
    function payBox(r) {
      const e = staff.find(x => x.employee_code === r.employee_code);
      const on = r.payslip_id && slipOf(r);
      if (!e || ['Paid', 'Exit'].includes(r.status)) return '';
      if (on) return h('p', { className: 'pr-note' }, `On the ${on.run.toLowerCase()} run of ${monthName(on.period.slice(0, 7))}. Record that payment to mark this Paid.`);
      const ticket = r.kind === 'Ticket';
      const days = r.status === 'Part paid' ? 15 : 30;
      const due = ticket ? +r.amount || +e.ticket_amount || 0 : Math.round((cents(e.basic) + cents(e.housing)) * days / 30) / 100;
      const [al, value] = field(ticket ? 'Fare to pay (AED)' : `Leave salary for ${days} days: basic plus accommodation (AED)`, 'number'); value.step = '0.01'; value.value = due || '';
      const [ml, into] = field('Pay run month', 'month'); into.value = today().slice(0, 7);
      const add = kind => run(async () => {
        if (!(+value.value > 0)) throw new Error('Type the amount.');
        if (!into.value) throw new Error('Choose the month.');
        const id = await saveVirtual(r), last = new Date(Date.UTC(+into.value.slice(0, 4), +into.value.slice(5), 0)).getUTCDate();
        const paidOn = today().slice(0, 7) === into.value ? today() : `${into.value}-${Math.min(27, last)}`;
        ok(await pc.rpc('pay_leave_add', { p_leave: id, p_period: `${into.value}-01`, p_run: kind, p_amount: +value.value, p_pay_date: paidOn }));
        month = into.value; runType = kind; view = 'Pay run'; who = '';
        return 'Added. Check it, then record the payment.';
      });
      return group('Pay this', [al, ml, h('div', { className: 'pr-toolbar' }, button('Pay with salary', () => add('Salary'), 'main'), button('Pay in a separate run', () => add('Separate')))]);
    }

    function editLeave(r) {
      const [kl, kind] = field('Type', '', ['Leave salary', 'Ticket']), [sl, state] = field('Status', '', ['Pending', 'Paid', 'Part paid', 'Upcoming', 'Exit', 'Not recorded']);
      const made = inputs([['year_no', 'Year number', 'number', r.year_no], ['due_date', 'Due date', 'date', r.due_date], ['amount', 'Amount (AED)', 'number', r.amount], ['note', 'Note', 'text', r.note]]);
      made[0][2].step = '1'; kind.value = r.kind || 'Leave salary'; state.value = r.status && r.status !== 'Accruing' ? r.status : 'Pending';
      drawer(r.id ? 'Edit record' : 'New record', [r.year_no && r.kind ? payBox(r) : '', group('Leave salary or ticket', [kl, sl, made.map(x => x[1])])], [
        button('Save record', () => run(async () => {
          const v = Object.fromEntries(made.map(([k, , i]) => [k, i.value.trim() || null]));
          if (!+v.year_no) throw new Error('Type the year number.');
          const row = { ...v, year_no: +v.year_no, amount: v.amount === null ? null : +v.amount, kind: kind.value, status: state.value, employee_code: r.employee_code };
          ok(await (r.id ? pc.from('pay_leave').update(row).eq('id', r.id) : pc.from('pay_leave').insert(row)));
        }), 'main'),
        r.id ? confirmButton('Delete record', async () => { ok(await pc.from('pay_leave').delete().eq('id', r.id)); }) : '']);
    }
    const leaveTable = (rows, withName) => grid([
      withName ? ['Employee', r => person((staff.find(e => e.employee_code === r.employee_code) || {}).employee_name || r.employee_code, r.employee_code)] : ['Year', r => String(r.year_no)],
      ['Type', r => r.kind], ['Due date', r => r.due_date ? nice(r.due_date) : '—'], ['Amount', r => r.amount === null ? '—' : money(r.amount), 1],
      ['Status', r => badge(r.payslip_id && r.status !== 'Paid' ? 'In pay run' : r.status)], ['Note', r => r.note || '']], rows, editLeave);

    const ledgerOf = (e, on = today(), exit) => window.WoflLeave(leave.filter(r => r.employee_code === e.employee_code), e.join_date, on, exit);
    const named = e => ({ ...e, employee_code: e.employee_code });
    function leaveList() {
      const books = staff.filter(e => e.active).map(e => ({ e, l: ledgerOf(named(e)) }));
      const open = [...books.flatMap(({ e, l }) => (l?.years || []).filter(r => !r.running && r.days > 0).map(r => ({ ...r, employee_code: e.employee_code }))),
        ...leave.filter(r => r.kind === 'Ticket' && ['Pending', 'Part paid'].includes(r.status) && staff.some(e => e.active && e.employee_code === r.employee_code))]
        .sort((a, b) => String(a.due_date).localeCompare(String(b.due_date)));
      return [section('Due now (and pending tickets)', open.length ? leaveTable(open, true) : empty('Nothing is due.')),
        section('Leave balance today, 2.5 days a month', grid([['Employee', x => person(x.e.employee_name, x.e.employee_code)],
          ['Balance days', x => x.l ? h('b', {}, x.l.balance.toFixed(2)) : 'No records or joining date', 1],
          ['Current year ends', x => { const r = x.l?.years.find(y => y.running); return r ? nice(r.due_date) : '—'; }]], books, x => go(() => { view = 'Employees'; who = x.e.employee_code; })))];
    }

    function planView() {
      const shift = n => go(() => { const d = new Date(Date.UTC(+month.slice(0, 4), +month.slice(5) - 1 + n, 1)); month = d.toISOString().slice(0, 7); });
      if (!desk) return [empty('The batch plan needs Cash Desk.')];
      return [h('div', { className: 'pr-toolbar' }, h('div', { className: 'pr-month' }, button('‹', () => shift(-1)), h('b', {}, monthName(month)), button('›', () => shift(1)))),
        window.WoflPlan.view({ h, money, button, section, grid, stat, run, desk, pc, month, label: monthName(month), staff, slips, field, today: today() })];
    }

    function payRun() {
      const period = month + '-01', days = new Date(+month.slice(0, 4), +month.slice(5), 0).getDate();
      const list = slips.filter(s => s.period === period && (s.run || 'Salary') === runType).sort((a, b) => a.employee_name.localeCompare(b.employee_name));
      const unpaid = list.filter(s => !s.paid_at);
      const bal = s => window.WoflBatches.state(s, lines), partPaid = list.some(s => !s.paid_at && bal(s).paid > 0);
      const createRun = async () => {
        const have = new Set(list.map(s => s.employee_code));
        const rows = staff.filter(e => e.active && !have.has(e.employee_code) && (!e.join_date || e.join_date <= `${month}-${days}`)).map(e => {
          return { employee_code: e.employee_code, employee_name: e.employee_name, designation: e.designation, branch: e.branch || null, erp_branch_id: e.erp_branch_id || null, period,
            pay_date: `${month}-${Math.min(27, days)}`, recipient: e.recipient,
            lop_days: e.join_date && e.join_date.startsWith(month) ? +e.join_date.slice(8) - 1 : 0,
            earnings: PAY.filter(([k]) => +e[k]).map(([k, label]) => ({ label, amount: +e[k] })),
            deductions: [] };
        });
        if (!rows.length) return 'Every active employee already has a payslip for this month.';
        ok(await pc.from('payslips').insert(rows));
        if (ready) ok(await pc.rpc('pay_apply'));
        return `${rows.length} draft payslip(s) created.`;
      };
      const exportList = async () => {
        await window.woflLoadXlsx();
        const rows = list.map(s => { const e = staff.find(x => x.employee_code === s.employee_code) || {};
          return [s.employee_code, s.employee_name, s.branch || e.branch || '', employerOf(s.employer || e.employer)?.name || '', employerOf(s.employer || e.employer)?.employer_id || '', e.bank || '', e.iban || '', +s.gross, +s.total_deductions, +s.net, s.paid_at || '']; });
        const book = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([['ID', 'Name', 'Branch', 'Employer', 'MOL ID', 'Bank', 'IBAN', 'Gross', 'Deductions', 'Net', 'Paid on'], ...rows]), 'Payroll');
        XLSX.writeFile(book, `WOFL-payroll-${month}${runType === 'Separate' ? '-separate' : ''}.xlsx`);
      };
      const shift = n => go(() => { const d = new Date(Date.UTC(+month.slice(0, 4), +month.slice(5) - 1 + n, 1)); month = d.toISOString().slice(0, 7); });
      const pick = h('input', { type: 'month', value: month, ariaLabel: 'Pay month', onchange: () => { if (pick.value) go(() => { month = pick.value; }); } });
      const [pl, paidOn] = field('Payment date', 'date'); paidOn.value = today();
      const state = !list.length ? 'Not started' : !unpaid.length ? 'Paid' : partPaid || unpaid.length < list.length ? 'Part paid' : 'Draft';
      const drafts = list.filter(s => !s.paid_at && !s.published_at && s.recipient);
      const salaries = sumOf(list.map(s => ({ n: +s.net - sumOf(s.earnings.filter(l => HELD.includes(l.label)), 'amount') })), 'n');
      const held = label => sumOf(list.flatMap(s => s.earnings).filter(l => l.label === label), 'amount');
      const booking = held('Leave salary') || held('Air ticket') ? h('p', {}, `In this run: salaries AED ${money(salaries)}, leave salary AED ${money(held('Leave salary'))}, air tickets AED ${money(held('Air ticket'))}. `,
        provisions?.opening ? 'Enter the bank payment under Payroll & Staff as usual. Once paid, the app moves leave and tickets to their provisions.' : 'Post a provision first if leave and tickets are to come out of it.') : '';
      // Art. 25: all deductions together are at most half the wage
      const heavy = list.filter(s => cents(s.total_deductions) - cents(s.lop_amount) > (cents(s.gross) - cents(s.lop_amount)) / 2);
      const warning = heavy.length ? h('p', { className: 'eos-warn', role: 'alert' }, `Deductions are more than half the wage for ${heavy.map(s => s.employee_name).join(', ')}. UAE law caps them at 50%.`) : '';
      const payrollLedger = () => {
        if (!desk || !list.length) return '';
        const accounts = (desk.accounts?.() || []).filter(a => a.active);
        const branches = desk.branches?.() || [];
        const branchKey = s => {
          const name = s.branch || staff.find(e => e.employee_code === s.employee_code)?.branch || '';
          const match = branches.find(b => String(b.name).trim().toLowerCase() === String(name).trim().toLowerCase());
          return { key: match?.id || '', name: name || 'Unassigned / company-wide' };
        };
        const branchRows = [...new Map(list.map(s => { const b = branchKey(s); return [b.key || '__unassigned__', b]; })).values()];
        const expense = accounts.filter(a => a.account_type === 'expense');
        const payable = accounts.filter(a => ['liability', 'control'].includes(a.account_type));
        const accountOptions = rows => rows.map(a => [a.id, `${a.code} · ${a.name}`]);
        const [bl, branch] = choice(h, 'Payroll branch', branchRows.map(b => [b.key || '__unassigned__', b.name]));
        const [el, expenseAccount] = choice(h, 'Payroll expense account', accountOptions(expense));
        const [pl, payableAccount] = choice(h, 'Net salaries payable account', accountOptions(payable));
        const [dl, deductionAccount] = choice(h, 'Deductions payable account', accountOptions(payable));
        const msg = h('span', { className: 'msg', role: 'status' });
        const totals = h('p', { className: 'pr-note' }), ledgerPreview = h('div');
        const selected = () => list.filter(s => (branch.value === '__unassigned__' ? !branchKey(s).key : branchKey(s).key === branch.value));
        const refresh = () => {
          const rows = selected(), gross = sumOf(rows, 'gross'), deductions = sumOf(rows, 'total_deductions'), net = gross - deductions, branchLabel = branch.value === '__unassigned__' ? 'Unassigned / company-wide' : (branchRows.find(b => (b.key || '__unassigned__') === branch.value)?.name || 'Company-wide');
          totals.textContent = `Selected branch: ${rows.length} payslip(s) · Gross AED ${money(gross)} · Deductions AED ${money(deductions)} · Net AED ${money(net)}. This creates a draft journal; review and post it in Journal.`;
          const accountsNow = desk.accounts?.() || [], expense = accountsNow.find(a => String(a.id) === String(expenseAccount.value)), payableAccountRow = accountsNow.find(a => String(a.id) === String(payableAccount.value)), deduction = accountsNow.find(a => String(a.id) === String(deductionAccount.value)), lines = [];
          if (gross > 0) lines.push({ account: expense, source: 'Payroll expense', debit: gross, credit: 0, memo: `Payroll · ${monthName(month)}`, branch: branchLabel });
          if (deductions > 0) lines.push({ account: deduction, source: 'Payroll deductions payable', debit: 0, credit: deductions, memo: 'Payroll deductions', branch: branchLabel });
          if (net > 0) lines.push({ account: payableAccountRow, source: 'Net salaries payable', debit: 0, credit: net, memo: 'Net salaries', branch: branchLabel });
          ledgerPreview.replaceChildren(lines.length && typeof desk.postingImpactPreview === 'function'
            ? desk.postingImpactPreview('Payroll accrual', lines, 'Gross payroll is debited to the selected expense account; deductions and net salaries are credited to their payable accounts.')
            : h('p', { className: 'pr-note' }, 'Choose a branch and posting accounts to see the payroll journal impact before creating the draft.'));
        };
        [branch, expenseAccount, payableAccount, deductionAccount].forEach(i => { i.onchange = refresh; i.oninput = refresh; }); refresh();
        const form = h('form', { className: 'pr-action' }, h('div', {}, h('b', {}, 'Finance Desk ledger handoff'), h('small', {}, 'Create one balanced, duplicate-safe accrual per payroll month and branch.')), h('div', { className: 'grid' }, bl, el, pl, dl), totals, ledgerPreview, h('div', { className: 'bar' }, h('button', { className: 'main' }, 'Create draft payroll journal'), msg));
        form.onsubmit = async event => {
          event.preventDefault(); msg.textContent = 'Creating draft…'; form.querySelector('button.main').disabled = true;
          try {
            const rows = selected(), gross = sumOf(rows, 'gross'), deductions = sumOf(rows, 'total_deductions');
            if (!rows.length || !(gross > 0)) throw new Error('Choose a branch with payroll cost.');
            if (!expenseAccount.value || !payableAccount.value || (deductions > 0 && !deductionAccount.value)) throw new Error('Choose all required posting accounts.');
            ok(await desk.sb.schema('acct').rpc('create_payroll_accrual', { p_period: period, p_branch_id: branch.value === '__unassigned__' ? null : branch.value, p_expense_account: expenseAccount.value, p_payable_account: payableAccount.value, p_deduction_account: deductionAccount.value || null, p_gross: gross, p_deductions: deductions, p_description: `Payroll accrual · ${monthName(month)} · ${branchRows.find(b => (b.key || '__unassigned__') === branch.value)?.name || 'Unassigned'}` }));
            msg.textContent = 'Draft payroll journal created. Open Journal to review and post it.'; form.querySelector('button.main').disabled = false;
          } catch (e) { msg.textContent = e.message || String(e); form.querySelector('button.main').disabled = false; }
        };
        const openPaymentLink = async () => {
          try {
            const [accruals, accounts, banks, cheques, links] = await Promise.all([
              desk.sb.schema('acct').from('journal_entries').select('id,entry_date,branch_id,description,source_id').eq('source_schema', 'payroll').eq('source_table', 'payslips').eq('status', 'posted').order('entry_date', { ascending: false }).limit(200),
              desk.sb.schema('acct').from('accounts').select('id,code,name,account_type').in('account_type', ['liability', 'control']).eq('active', true).order('code'),
              desk.sb.from('cd_bank').select('id,day,payee,ref,money_out').gt('money_out', 0).order('day', { ascending: false }).limit(1000),
              desk.sb.from('cd_cheques').select('id,day,revised,payee,cheque_no,amount,status').not('status', 'in', '(Returned,Cancelled)').order('day', { ascending: false }).limit(1000),
              desk.sb.schema('acct').from('payroll_payment_links').select('bank_id,cheque_id')
            ]);
            if (accruals.error) throw accruals.error; if (accounts.error) throw accounts.error; if (banks.error) throw banks.error; if (cheques.error) throw cheques.error; if (links.error) throw links.error;
            const usedBank = new Set((links.data || []).map(x => String(x.bank_id)).filter(Boolean)), usedCheque = new Set((links.data || []).map(x => String(x.cheque_id)).filter(Boolean));
            const sourceRows = [
              ...(banks.data || []).filter(x => !usedBank.has(String(x.id))).map(x => ({ ...x, key: `b:${x.id}`, label: `Bank · ${nice(x.day)} · ${x.payee || x.ref || 'Outflow'} · AED ${money(x.money_out)}` })),
              ...(cheques.data || []).filter(x => !usedCheque.has(String(x.id))).map(x => ({ ...x, key: `c:${x.id}`, label: `Cheque · ${nice(x.revised || x.day)} · ${x.payee || x.cheque_no || 'Cheque'} · AED ${money(x.amount)}` }))
            ];
            if (!accruals.data?.length) return alert('There are no posted payroll accruals to settle. Create and post the monthly accrual first.');
            if (!sourceRows.length) return alert('There are no unmatched bank outflows or cheques available for payroll.');
            const [al, accrual] = choice(h, 'Posted payroll accrual', (accruals.data || []).map(x => [x.id, `${nice(x.entry_date)} · ${x.description || x.source_id}`]));
            const [sl, source] = choice(h, 'Bank outflow or cheque', sourceRows.map(x => [x.key, x.label]));
            const [pl, payable] = choice(h, 'Payable account to settle', (accounts.data || []).map(x => [x.id, `${x.code} · ${x.name}`]));
            const [ml, amountInput] = field('Amount (AED)', 'number'); amountInput.min = '0.01'; amountInput.step = '0.01'; amountInput.value = '';
            const status = h('span', { className: 'msg', role: 'status' });
            const form = h('form', { className: 'pr-action' }, h('p', {}, 'Select the posted payroll accrual and the exact bank or cheque evidence. The source cannot be linked twice.'), h('div', { className: 'grid' }, al, sl, pl, ml), status);
            form.onsubmit = async event => {
              event.preventDefault(); status.textContent = 'Posting payment…'; form.querySelector('button.main').disabled = true;
              try {
                const src = sourceRows.find(x => x.key === source.value); if (!src) throw new Error('Choose a payment source.');
                const payload = { p_accrual_journal_id: accrual.value, p_bank_id: src.key.startsWith('b:') ? +src.id : null, p_cheque_id: src.key.startsWith('c:') ? +src.id : null, p_amount: +amountInput.value || null, p_payable_account_id: payable.value || null };
                ok(await desk.sb.schema('acct').rpc('post_payroll_payment', payload));
                status.textContent = 'Payroll payment posted and linked in the Journal.';
                setTimeout(() => box.querySelector('.pr-shade')?.remove(), 700);
              } catch (e) { status.textContent = e.message || String(e); form.querySelector('button.main').disabled = false; }
            };
            drawer('Link payroll payment', form, [button('Post payment', () => form.requestSubmit(), 'main'), button('Cancel', () => box.querySelector('.pr-shade')?.remove())]);
          } catch (e) { alert(e.message || String(e)); }
        };
        return h('details', { className: 'card', open: false }, h('summary', {}, 'Finance Desk ledger handoff'), form, button('Link bank payment to posted payroll', openPaymentLink, 'secondary'));
      };
      return [
        h('div', { className: 'pr-toolbar' }, h('div', { className: 'pr-seg' }, ['Salary', 'Separate'].map(t => button(`${t} run`, () => go(() => { runType = t; }), t === runType ? 'sel' : ''))), h('div', { className: 'pr-month' }, button('‹', () => shift(-1)), pick, button('›', () => shift(1))), badge(state),
          h('span', { className: 'pr-space' }), list.length && !batched ? button('WPS SIF file', () => sifPanel(list)) : '', list.length ? button('Bank list (Excel)', exportList) : '', runType === 'Salary' ? button(list.length ? 'Add missing employees' : 'Create pay run', () => run(createRun), list.length ? '' : 'main') : button('Choose leave or ticket', () => go(() => { view = 'Leave and tickets'; }))),
        booking, warning,
        h('div', { className: 'pr-stats' }, stat('Net payroll', 'AED ' + money(sumOf(list, 'net')), `${list.length} employees`), stat('Gross pay', money(sumOf(list, 'gross')), 'Before deductions'),
          stat('Deductions', money(sumOf(list, 'total_deductions')), 'Including unpaid days'), stat('Still to pay', money(sumOf(list.map(s => ({ n: bal(s).balance })), 'n')), `${unpaid.length} payslips`)),
        unpaid.length ? h('div', { className: 'pr-action' }, h('div', {}, h('b', {}, `${monthName(month)} is waiting for payment`), h('small', {}, batched ? 'Review each row, then pay in batches below.' : 'Review each row, then record the payment.')),
          batched ? '' : pl, drafts.length ? confirmButton(`Send ${drafts.length} to staff`, async () => { ok(await pc.from('payslips').update({ published_at: new Date().toISOString() }).in('id', drafts.map(s => s.id))); }) : '',
          batched ? '' : confirmButton('Record payment', async () => {
            if (!paidOn.value) throw new Error('Choose the payment date.');
            ok(await pc.from('payslips').update({ paid_at: paidOn.value }).in('id', unpaid.map(s => s.id)));
          }, 'main')) : '',
        ...(batched && list.length ? window.WoflBatches.view({ h, ok, pc, field, money, today, button, confirmButton, section, grid, drawer, run, list, lines, slips, staff, employerOf, sifPanel, month, runType, editSlip, pay: PAY, isCash: window.WoflSif.isCash, desk }) : []),
        payrollLedger(),
        list.length ? grid([['Employee', s => person(s.employee_name, s.employee_code)], ['Branch', s => s.branch || staff.find(e => e.employee_code === s.employee_code)?.branch || 'Unassigned'], ...PAY.map(([, label]) => [label, s => money(amount(s.earnings, label) || 0), 1]), ['Gross', s => money(s.gross), 1], ['Unpaid days', s => String(+s.lop_days || '—'), 1],
          ['Deductions', s => money(s.total_deductions), 1], ['Net pay', s => h('b', {}, money(s.net)), 1], ['Balance', s => money(bal(s).balance), 1], ['Status', s => badge(s.paid_at ? 'Paid' : bal(s).paid ? 'Part paid' : s.published_at ? 'Sent' : 'Draft')]], list, editSlip,
          ['Total', ...PAY.map(([, label]) => money(sumOf(list.map(s => ({ n: amount(s.earnings, label) || 0 })), 'n'))), money(sumOf(list, 'gross')), '', money(sumOf(list, 'total_deductions')), money(sumOf(list, 'net')), money(sumOf(list.map(s => ({ n: bal(s).balance })), 'n')), ''])
          : empty(runType === 'Salary' ? `No pay run for ${monthName(month)} yet. Create one from your active employees.` : `Nothing in a separate run for ${monthName(month)}. Open a record under Leave and tickets and choose Pay in a separate run.`)];
    }

    function directory() {
      const count = on => staff.filter(e => e.active === on).length, holder = h('div', {});
      const show = () => {
        const rows = staff.filter(e => e.active === (filter === 'Active') && (!firmFilter || (firmFilter === 'none' ? !employerOf(e.employer) && !window.WoflSif.isCash(e.employee_code) : e.employer === firmFilter)) && `${e.employee_name} ${e.employee_code} ${e.designation || ''}`.toLowerCase().includes(search.toLowerCase()));
        holder.replaceChildren(rows.length ? grid([['Employee', e => person(e.employee_name, e.designation || e.employee_code)], ['Employee ID', e => e.employee_code],
          ...(employers.length ? [['Employer', e => window.WoflSif.isCash(e.employee_code) ? 'Cash' : employerOf(e.employer)?.name || h('span', { className: 'pr-badge due' }, 'Not set')]] : []),
          ['Joining date', e => e.join_date ? nice(e.join_date) : h('span', { className: 'pr-badge due' }, 'Missing')], ['Monthly salary', e => money(salaryOf(e)), 1], ['Status', e => badge(e.active ? 'Active' : 'Inactive')]],
          rows, e => go(() => { who = e.employee_code; })) : empty('No employees match.'));
      };
      const find = h('input', { type: 'search', placeholder: 'Search name, ID or designation', value: search, oninput: () => { search = find.value; show(); } });
      show();
      const [, firms] = field('', '', []);
      firms.ariaLabel = 'Employer';
      [['', 'All employers'], ...employers.map(c => [c.id, c.name]), ['none', 'No employer set']].forEach(([v, t]) => firms.add(new Option(t, v)));
      firms.value = firmFilter; firms.onchange = () => { firmFilter = firms.value; show(); };
      const unset = employers.length ? staff.filter(e => e.active && !window.WoflSif.isCash(e.employee_code) && !employerOf(e.employer)).length : 0;
      const limit = new Date(Date.parse(today()) + 60 * 864e5).toISOString().slice(0, 10);
      if (desk && !savedTitles) readTitles().catch(() => {});
      const expiring = staff.filter(e => e.active).flatMap(e => DOCS.filter(([, k]) => e[k] && e[k] <= limit).map(([, k, label]) => ({ e, label, on: e[k] }))).sort((a, b) => a.on.localeCompare(b.on));
      return [expiring.length ? section('Documents expired or expiring within 60 days', grid([['Employee', x => person(x.e.employee_name, x.e.employee_code)], ['Document', x => x.label], ['Expiry', x => nice(x.on)],
          ['Status', x => badge(x.on < today() ? 'Due' : 'Upcoming')]], expiring, x => go(() => { who = x.e.employee_code; }))) : '',
        h('div', { className: 'pr-toolbar' }, h('div', { className: 'pr-seg' }, ['Active', 'Inactive'].map(f => button(`${f} (${count(f === 'Active')})`, () => go(() => { filter = f; }), f === filter ? 'sel' : ''))),
        find, employers.length ? firms : '', h('span', { className: 'pr-space' }), button('Employers (MOL IDs)', employerList), desk ? button('Designations', () => readTitles().then(designations)) : '', button('Titles and managers', editDesignations), button('Add from past payslips', () => run(async () => {
          const have = new Set(staff.map(e => e.employee_code));
          const last = [...new Map(slips.filter(s => s.run !== 'Separate').map(s => [s.employee_code, s])).values()].filter(s => !have.has(s.employee_code));
          if (!last.length) return 'No new employees in past payslips.';
          ok(await pc.from('pay_employees').insert(last.map(s => ({ employee_code: s.employee_code, employee_name: s.employee_name, designation: s.designation, recipient: s.recipient,
            ...Object.fromEntries(PAY.map(([k, label]) => [k, +amount(s.earnings, label) || 0])) }))));
          return `${last.length} employee(s) added.`;
        })), button('+ Add employee', () => editPerson({}), 'main')),
        unset ? h('p', { className: 'pr-note' }, `${unset} active employee(s) have no employer MOL ID, so they are left out of the salary files.`) : '', holder];
    }

    function orgChart() {
      if (!hasManagers()) return [empty('Run supabase/phase24.sql first.')];
      const t = window.WoflOrg.tree(staff);
      const card = e => h('div', { className: 'org-card' }, h('b', {}, e.employee_name), h('small', {}, e.designation || 'No title'));
      // a team with nobody under it is stacked, which keeps the chart narrow
      const branch = n => h('li', {}, card(n.e), n.team.length ? h('ul', { className: n.team.every(x => !x.team.length) ? 'stack' : '' }, n.team.map(branch)) : '');
      const chart = h('div', { className: 'org' }, h('h3', {}, 'WOFL organisation chart'), h('ul', {}, t.roots.map(branch)),
        t.roots.length && t.alone.length ? h('div', { className: 'org-alone' }, h('b', {}, 'Not placed yet'), t.alone.map(card)) : '',
        t.loop.length ? h('p', { className: 'pr-note' }, `Reporting in a circle: ${t.loop.map(e => e.employee_name).join(', ')}`) : '');
      const download = async () => {
        try {
          await window.woflLoadHtml2Canvas();
          const canvas = await window.html2canvas(chart, { scale: 2, backgroundColor: getComputedStyle(chart).backgroundColor });
          const data = Uint8Array.from(atob(canvas.toDataURL('image/jpeg', 0.92).split(',')[1]), c => c.charCodeAt(0));
          Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([data], { type: 'image/jpeg' })), download: 'WOFL-organisation-chart.jpg' }).click();
        } catch (e) { msg.textContent = `The picture could not be made: ${e.message}`; }
      };
      const bar = h('div', { className: 'pr-toolbar' }, h('span', { className: 'pr-space' }), button('Titles and managers', editDesignations), t.roots.length ? button('Download JPEG', download, 'main') : '');
      return [bar, t.roots.length ? h('div', { className: 'org-scroll' }, chart) : empty('Choose who each person reports to, and the chart appears here.')];
    }

    let matchData = null;
    function bankMatch() {
      if (!desk) return [empty('Open this from Cash Desk.')];
      if (!matchData) {
        void (async () => {
          const setup = await deskSetup(), bank = [];
          for (let from = 0; ; from += 1000) {
            const rows = ok(await desk.sb.from('cd_bank').select('*').gt('money_out', 0).order('id').range(from, from + 999));
            bank.push(...rows); if (rows.length < 1000) break;
          }
          matchData = { bank, matches: setup.salary_matches || [], from: setup.salary_books_from };
          render();
        })().catch(e => { msg.textContent = e.message; });
        return [empty('Loading bank payments…')];
      }
      return window.WoflWages.view({ h, ok, pc, desk, money, slips, lines, button, section, drawer, data: matchData,
        run: job => { matchData = null; return run(job); } });
    }

    function profile(emp) {
      const mine = slips.filter(s => s.employee_code === emp.employee_code).reverse();
      const d = emp.join_date, now = today(), year = +now.slice(0, 4);
      const served = d ? Math.max(0, year - +d.slice(0, 4) - (yearsOn(d, year - +d.slice(0, 4)) > now ? 1 : 0)) : 0;
      const book = ledgerOf(emp);
      const records = [...(book?.years || []).map(r => ({ ...r, employee_code: emp.employee_code })), ...leave.filter(r => r.employee_code === emp.employee_code && (r.kind === 'Ticket' || r.status === 'Exit' || !r.due_date))].sort((a, b) => b.year_no - a.year_no);
      return [
        button('‹ All employees', () => go(() => { who = ''; }), 'pr-back'),
        h('div', { className: 'pr-hero' }, person(emp.employee_name, [emp.designation, emp.employee_code].filter(Boolean).join(', ')), badge(emp.active ? 'Active' : 'Inactive'),
          h('span', { className: 'pr-space' }), button('End of service', () => go(() => { view = 'End of service'; eosWho = emp.employee_code; who = ''; })), button('Edit profile', () => editPerson(emp), 'main')),
        h('div', { className: 'pr-stats' }, stat('Monthly salary', 'AED ' + money(salaryOf(emp)), 'Current'), stat('Joined', d ? nice(d) : 'Missing', d ? `${served} completed years` : 'Add it in Edit profile'),
          stat('Loans outstanding', money(due(emp)), 'Still to recover'), stat('Paid to date', money(sumOf(mine.filter(s => s.paid_at), 'net')), `${mine.length} payslips`)),
        h('div', { className: 'pr-two' }, section('Pay', facts([['Employer', employerOf(emp.employer) && `${employerOf(emp.employer).name} (${employerOf(emp.employer).employer_id})`], ...PAY.map(([k, label]) => [label, +emp[k] ? money(emp[k]) : '']), ['Bank', emp.bank], ['IBAN or card', emp.iban], ['Routing code', emp.routing_code], ['MOHRE person ID', emp.mol_id]])),
          section('Contact', facts([['Phone', emp.phone], ['Email', emp.email], ['App user', (users.find(u => u.user_id === emp.recipient) || {}).email]]))),
        section(book ? `Leave salary and tickets: balance ${book.balance.toFixed(2)} days` : 'Leave salary and tickets', h('div', { className: 'pr-toolbar' }, button('+ Add record', () => editLeave({ employee_code: emp.employee_code, year_no: served + 1, due_date: d ? yearsOn(d, served + 1) : null }))),
          records.length ? leaveTable(records) : empty('No records yet.')),
        section('Documents', facts(DOCS.map(([no, expiry, label]) => [label, [no && emp[no], emp[expiry] && `expires ${nice(emp[expiry])}`].filter(Boolean).join(', ')]))),
        section('Loans and deductions', (() => {
          const rows = schedules.filter(x => x.employee_code === emp.employee_code).map(x => ({ x, ...window.WoflLoans.state(x, slips, receipts, today().slice(0, 7)) }));
          return rows.length ? grid([['For', r => r.x.title], ['Type', r => r.x.kind], ['Monthly', r => money(r.x.instalment), 1], ['Still owed', r => r.balance === null ? '—' : money(r.balance), 1], ['Status', r => badge(r.label)]],
            rows, r => go(() => { view = window.WoflLoans.isLoan(r.x) ? 'Loans' : 'Deductions'; who = ''; })) : empty('None.');
        })()),
        section('Payslips', mine.length ? grid([['Month', s => monthName(s.period.slice(0, 7)) + (s.run === 'Separate' ? ' (separate)' : '')], ['Gross', s => money(s.gross), 1], ['Deductions', s => money(s.total_deductions), 1], ['Net pay', s => h('b', {}, money(s.net)), 1],
          ['Status', s => badge(s.paid_at ? 'Paid' : 'Draft')]], mine) : empty('No payslips yet.'))];
    }

    function provisionView() {
      if (!desk) return [empty('Open Payroll inside Cash Desk to post provisions.')];
      provMonth = provMonth || today().slice(0, 7);
      const P = window.WoflProvision, now = P.monthly(staff, provMonth), first = provisions?.opening;
      const pick = h('input', { type: 'month', value: provMonth, ariaLabel: 'Provision month', onchange: () => { if (pick.value) go(() => { provMonth = pick.value; }); } });
      const start = first ? null : P.opening(staff, leave, window.WoflLeave, provMonth);
      const open = start ? inputs([['leave', 'Leave salary already owed (AED)', 'number', start.leave], ['ticket', 'Tickets already owed (AED)', 'number', start.ticket]]) : [];
      const posted = provisions?.months || [], done = posted.find(m => m.month === provMonth);
      const save = async change => {
        const setup = await deskSetup(), accounts = ['Leave salary expense', 'Air ticket expense', 'Leave salary provision', 'Air ticket provision'];
        const next = change(setup.provisions || { months: [], paid: [] });
        if (next?.opening) next.paid = paidOut(next);
        const missing = accounts.filter(a => !(setup.categories || []).includes(a));
        if (missing.length) {
          await desk.saveSetup('account_info', { ...setup.account_info, ...Object.fromEntries(missing.map(a => [a, { ...setup.account_info?.[a], type: a.endsWith('expense') ? 'Expense' : 'Other Current Liability' }])) });
          await desk.saveSetup('categories', [...(setup.categories || []), ...missing]);
        }
        await desk.saveSetup('provisions', next); await desk.reload();
      };
      const post = () => run(async () => {
        if (provMonth > today().slice(0, 7)) throw new Error('That month has not started.');
        if (first && provMonth < first.day.slice(0, 7)) throw new Error('That month is before the first provision month.');
        const day = [P.monthEnd(provMonth), today()].sort()[0];
        await save(pv => ({ ...pv,
          opening: pv.opening || { day: `${provMonth}-01`, ...Object.fromEntries(open.map(([k, , i]) => [k, +i.value || 0])) },
          months: [...(pv.months || []).filter(m => m.month !== provMonth), { month: provMonth, day, leave: now.leave, ticket: now.ticket }].sort((a, b) => a.month.localeCompare(b.month)) }));
        return `${monthName(provMonth)} posted to the accounts.`;
      });
      const noTicket = staff.filter(e => e.active && !+e.ticket_amount).length;
      return [
        h('div', { className: 'pr-toolbar' }, pick, badge(done ? 'Done' : 'Draft'), h('span', { className: 'pr-space' }), button(done ? 'Post again' : 'Post provision', post, 'main')),
        h('div', { className: 'pr-stats' }, stat('Leave salary', 'AED ' + money(now.leave), 'A twelfth of basic plus accommodation'), stat('Air tickets', 'AED ' + money(now.ticket), noTicket ? `${noTicket} employee(s) have no ticket estimate` : 'A twelfth of the yearly estimate')),
        start ? section('First posting only: what is already owed', h('p', {}, 'Worked out from the leave records. Check it: it goes to opening balances, not to this month’s cost.'), h('div', {}, open.map(x => x[1]))) : '',
        now.rows.length ? grid([['Employee', r => person(r.name, r.code)], ['Leave salary', r => money(r.leave), 1], ['Air ticket', r => money(r.ticket), 1]], now.rows) : empty('No active employees.'),
        posted.length ? section('Posted', grid([['Month', m => monthName(m.month)], ['Leave salary', m => money(m.leave), 1], ['Air ticket', m => money(m.ticket), 1],
          ['', m => confirmButton('Remove', () => save(pv => { const months = pv.months.filter(x => x.month !== m.month); return months.length ? { ...pv, months } : { months, paid: [] }; }))]], posted)) : ''];
    }

    function eos() {
      const emp = staff.find(e => e.employee_code === eosWho);
      return window.WoflEos({ h, field, today, staff, slips: slips.filter(s => s.run !== 'Separate'), leave, advanceDue: emp ? due(emp) : 0, code: eosWho, leaveOn: date => emp ? ledgerOf(emp, date, true) : null, pick: code => go(() => { eosWho = code; }) });
    }

    function render() {
      const emp = view === 'Employees' && staff.find(e => e.employee_code === who);
      msg.textContent = note;
      box.replaceChildren(h('header', { className: 'pr-head' }, h('h2', {}, 'Payroll'),
        h('div', { className: 'pr-tabs' }, ['Pay run', 'Batch plan', 'Employees', 'Leave and tickets', 'Loans', 'Deductions', 'Provisions', 'End of service', 'Org chart', 'Bank match'].map(v => button(v, () => go(() => { view = v; who = ''; }), v === view ? 'sel' : '')))),
        msg, ...(emp ? profile(emp) : view === 'Employees' ? directory() : view === 'Pay run' ? payRun() : view === 'Batch plan' ? planView() : view === 'End of service' ? [eos()] : view === 'Provisions' ? provisionView() : view === 'Org chart' ? orgChart() : view === 'Bank match' ? bankMatch()
        : view === 'Loans' || view === 'Deductions' ? window.WoflLoans.view({ h, ok, field, money, today, pc, nice, monthName, staff, slips, schedules, receipts, skips, ready, run, go, grid, stat, section, drawer, group, button, confirmButton, facts, badge, person, empty, ensureLoanAccount }, view) : leaveList()));
      // on a narrow screen the chosen tab is kept in view
      const tabs = box.querySelector('.pr-tabs'), on = tabs?.querySelector('.sel');
      if (on && tabs.scrollWidth > tabs.clientWidth) tabs.scrollLeft = on.offsetLeft - tabs.offsetLeft - 16;
    }
    load({ backgroundSync: true }).catch(e => box.replaceChildren(h('p', { className: 'msg' }, `Payroll could not open: ${e.message}. Sign in on the Admin page, and check the payroll SQL has been run.`)));
    return [box];
  };
})();
