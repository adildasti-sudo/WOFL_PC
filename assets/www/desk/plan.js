/* Payroll -> Batch plan: decide ahead who is paid in which batch, against the cash expected. */
(() => {
  const COUNT = [1, 2, 3, 4, 5, 6], cents = n => Math.round((+n || 0) * 100);
  // rows: [{ batch, amount }]. A batch of 0 is on hold.
  const summary = rows => COUNT.map(n => {
    const mine = rows.filter(r => +r.batch === n);
    return { n, people: mine.length, need: mine.reduce((t, r) => t + cents(r.amount), 0) / 100 };
  }).filter(b => b.people);
  const ref = (month, n) => `PAY-${month.slice(2, 4)}${month.slice(5)}-B${n}`;
  // one cashflow line per dated batch
  const entries = (month, label, dates, sum) => sum.filter(b => dates[b.n] && b.need > 0)
    .map(b => ({ day: dates[b.n], kind: 'out', payee: `Salaries ${label}, batch ${b.n}`, amount: b.need, category: 'Payroll & Staff', status: 'Scheduled', ref: ref(month, b.n) }));
  // what to write so the cashflow matches the plan; a dropped batch is cancelled, never deleted
  const changes = (month, existing, wanted) => {
    const mine = existing.filter(p => String(p.ref || '').startsWith(ref(month, '')));
    const keys = ['day', 'amount', 'payee', 'status'];
    return {
      insert: wanted.filter(w => !mine.some(p => p.ref === w.ref)),
      update: mine.flatMap(p => {
        const w = wanted.find(x => x.ref === p.ref);
        if (!w) return p.status === 'Cancelled' ? [] : [{ id: p.id, status: 'Cancelled' }];
        return keys.some(k => String(k === 'amount' ? +p[k] : p[k]) !== String(w[k])) ? [{ id: p.id, ...Object.fromEntries(keys.map(k => [k, w[k]])) }] : [];
      }),
    };
  };
  // cash has no bank statement, so each paid cash line becomes a bank entry; an undone one is removed
  const cashEntries = ({ lines, slips, batchOf, account, type, since, existing }) => {
    const marker = l => `Payroll line ${l.id}`, paid = lines.filter(l => l.method === 'Cash' && l.paid_at && l.paid_at >= since);
    const slip = l => slips.find(x => x.id === l.payslip_id) || {};
    const refOf = l => {
      if (l.transfer_ref) return l.transfer_ref;
      const month = String(l.period).slice(0, 7), n = l.run === 'Salary' && batchOf(month, slip(l).employee_code);
      return n ? ref(month, n) : null;
    };
    return {
      insert: paid.filter(l => !existing.some(b => String(b.notes || '').includes(marker(l)))).map(l =>
        ({ day: l.paid_at, account, type, category: 'Payroll & Staff', payee: slip(l).employee_name || 'Salary', money_out: +l.amount, ref: refOf(l), notes: `${marker(l)} · ${l.payment_kind || 'Salary'}` })),
      // paid before the batch was planned: give it the reference once there is one
      link: existing.flatMap(b => { const l = paid.find(x => String(b.notes || '').includes(marker(x))); return !b.ref && l && refOf(l) ? [{ id: b.id, ref: refOf(l) }] : []; }),
      remove: existing.filter(b => !paid.some(l => String(b.notes || '').includes(marker(l)) && +b.money_out === +l.amount && b.day === l.paid_at)).map(b => b.id),
    };
  };
  // a month with no plan of its own starts from the latest earlier one
  const forMonth = (saved, month) => {
    const months = saved.months || {}, last = Object.keys(months).filter(m => m < month).sort().pop();
    return months[month] ? structuredClone(months[month]) : { batch: { ...months[last]?.batch }, date: {} };
  };
  // the salary workbook: the sheet named for the month, else the last one with a "Salary Batch" column
  const fromWorkbook = (book, label, staff) => {
    const sheets = book.SheetNames.map(name => ({ name, rows: XLSX.utils.sheet_to_json(book.Sheets[name], { header: 1 }) }))
      .filter(s => (s.rows[0] || []).includes('Salary Batch'));
    const sheet = sheets.find(s => s.name === label) || sheets.pop();
    if (!sheet) throw new Error('No sheet with a “Salary Batch” column.');
    const [head, ...rows] = sheet.rows, at = k => head.indexOf(k), first = s => String(s || '').trim().toLowerCase().split(/\s+/)[0];
    const batch = {};
    for (const r of rows) {
      const n = +r[at('Salary Batch')], id = String(r[at('MOL ID')] || '').trim();
      if (!r[at('Name')] || !COUNT.concat(7).includes(n)) continue;
      const named = staff.filter(x => first(x.employee_name) === first(r[at('Name')]));
      const e = staff.find(x => x.employee_code === id || x.mol_id === id) || (named.length === 1 ? named[0] : null);
      if (e) batch[e.employee_code] = n === 7 ? 0 : n; // 7 is used in the sheet for held salaries
    }
    return { sheet: sheet.name, batch };
  };

  function view({ h, money, button, section, grid, stat, run, desk, pc, month, label, staff, slips, field, today }) {
    const box = h('div', {}, h('p', {}, 'Loading the plan…'));
    const slipOf = e => slips.find(s => s.employee_code === e.employee_code && s.period === month + '-01' && (s.run || 'Salary') === 'Salary');
    const rows = staff.filter(e => e.active || slipOf(e)).map(e => {
      const slip = slipOf(e);
      return { code: e.employee_code, name: e.employee_name, estimate: !slip,
        amount: slip ? +slip.net : ['basic', 'housing', 'transport', 'other'].reduce((t, k) => t + cents(e[k]), 0) / 100 };
    });
    const branchEdits = {}, branchIdEdits = {};
    const erpBranches = (desk.branches?.() || []).filter(b => b.active !== false);
    const branchOptions = erpBranches.length ? erpBranches.map(b => [b.id, b.name]) : [...new Set((desk.setup().branches || []).filter(Boolean))].sort((a, b) => a.localeCompare(b));
    (async () => {
      const { data, error } = await desk.sb.from('cd_setup').select('*').eq('key', 'salary_plan');
      if (error) throw error;
      const saved = data[0]?.value || {}, plan = forMonth(saved, month), totals = h('div', {});
      const listed = () => rows.map(r => {
        const employee = staff.find(e => e.employee_code === r.code) || {};
        const existingId = employee.erp_branch_id || erpBranches.find(b => String(b.name).trim().toLowerCase() === String(employee.branch || '').trim().toLowerCase())?.id || '';
        const branchId = branchIdEdits[r.code] ?? existingId;
        const branch = branchEdits[r.code] ?? (erpBranches.find(b => String(b.id) === String(branchId))?.name || employee.branch || '');
        return { ...r, branch, branchId, batch: plan.batch[r.code] || 0 };
      });
      const wanted = () => entries(month, label, plan.date, summary(listed()));
      const save = async () => {
        const list = listed(), unassigned = list.filter(r => r.batch && !r.branch);
        if (unassigned.length) throw new Error(`Assign a cost branch for: ${unassigned.map(r => r.name).join(', ')}.`);
        for (const r of list) {
          const employee = staff.find(e => e.employee_code === r.code);
          if (pc && employee && ((employee.branch || '') !== r.branch || (employee.erp_branch_id || '') !== (r.branchId || ''))) {
            const result = await pc.from('pay_employees').update({ branch: r.branch || null, erp_branch_id: r.branchId || null }).eq('id', employee.id);
            if (result.error) throw result.error;
            employee.branch = r.branch || null; employee.erp_branch_id = r.branchId || null;
          }
        }
        saved.months = { ...saved.months, [month]: plan };
        await desk.saveSetup('salary_plan', saved);
        const book = () => desk.sb.from('cd_plan'), must = r => { if (r.error) throw r.error; return r.data; };
        const todo = changes(month, must(await book().select('*').like('ref', ref(month, '') + '%')), wanted());
        if (todo.insert.length) must(await book().insert(todo.insert));
        for (const { id, ...change } of todo.update) must(await book().update(change).eq('id', id));
        await desk.reload();
      };
      const input = (type, value, aria, set) => h('input', { type, value: value ?? '', ariaLabel: aria, onchange: e => { set(e.target.value); changed(); } });
      const state = h('span', { className: 'pr-plan', role: 'status' });
      const changed = () => { state.textContent = 'Not saved yet'; totals.replaceChildren(table()); };
      const table = () => {
        const list = listed(), sum = summary(list), want = wanted();
        const held = list.filter(r => !r.batch).reduce((t, r) => t + cents(r.amount), 0) / 100;
        const need = sum.reduce((t, b) => t + cents(b.need), 0) / 100, seen = {};
        // the forecast as it will be once this plan is saved
        const draft = book => [...book.filter(p => !String(p.ref || '').startsWith(ref(month, ''))),
          ...want.map(w => ({ ...w, id: book.find(p => p.ref === w.ref)?.id || w.ref }))];
        const balance = date => {
          const m = date.slice(0, 7), days = seen[m] ||= desk.cash(m, draft);
          return days?.find(d => d.day === date)?.live;
        };
        const after = sum.map(b => plan.date[b.n] && plan.date[b.n] >= today ? balance(plan.date[b.n]) : undefined);
        const low = after.filter(v => v !== undefined).sort((a, b) => a - b)[0];
        const show = (b, i) => !plan.date[b.n] ? 'Set a date' : plan.date[b.n] < today ? 'Date passed' : after[i] === undefined ? '—'
          : h('b', { className: after[i] < 0 ? 'eos-short' : '' }, (after[i] < 0 ? 'Short ' : '') + money(Math.abs(after[i])));
        const undated = sum.filter(b => !plan.date[b.n]).length;
        const branchTotals = [...new Map(list.filter(r => r.batch).reduce((out, r) => {
          const current = out.get(r.branch || 'Unassigned') || { branch: r.branch || 'Unassigned', people: 0, amount: 0 };
          current.people++; current.amount += +r.amount || 0; out.set(current.branch, current); return out;
        }, new Map())).values()];
        return h('div', {}, h('div', { className: 'pr-stats' }, stat('Planned salaries', 'AED ' + money(need), `${list.filter(r => r.batch).length} employees`),
          stat('Lowest balance after salaries', low === undefined ? '—' : money(low), 'From the monthly cashflow'), stat('On hold', money(held), `${list.filter(r => !r.batch).length} employees`)),
          grid([['Batch', b => `Batch ${b.n} (${b.people})`], ['Salaries', b => money(b.need), 1],
            ['Planned date', b => input('date', plan.date[b.n], `Date for batch ${b.n}`, v => { plan.date[b.n] = v; })],
            ['Cash balance that day', b => show(b, sum.indexOf(b)), 1], ['Cashflow ref', b => ref(month, b.n)]], sum),
          branchTotals.length ? section('Payroll cost by branch', grid([['Branch', r => r.branch], ['Employees', r => r.people, 1], ['Planned cost', r => money(r.amount), 1]], branchTotals)) : '',
          h('p', { className: 'pr-plan' }, undated ? `${undated} batch(es) have no date and will not appear in the cashflow.` : 'Saving puts each batch in the monthly cashflow. Match bank payments to it on the Bank tab.'));
      };
      const pick = r => {
        const s = h('select', { ariaLabel: `Batch for ${r.name}`, onchange: () => { plan.batch[r.code] = +s.value; changed(); } },
          [0, ...COUNT].map(n => h('option', { value: n }, n ? `Batch ${n}` : 'Hold')));
        s.value = plan.batch[r.code] || 0; return s;
      };
      const branchPick = r => {
        const s = h('select', { ariaLabel: `Cost branch for ${r.name}`, onchange: () => { branchEdits[r.code] = s.value; changed(); } },
          [['', 'Choose branch'], ...branchOptions].map(v => Array.isArray(v) ? new Option(v[1], v[0]) : new Option(v, v)));
        s.value = r.branchId || (erpBranches.length ? '' : r.branch) || ''; s.onchange = () => { branchIdEdits[r.code] = s.value; branchEdits[r.code] = erpBranches.find(b => String(b.id) === String(s.value))?.name || s.value; changed(); }; return s;
      };
      const file = h('input', { type: 'file', accept: '.xlsx', hidden: true, ariaLabel: 'Import batches from the salary workbook', onchange: () => file.files[0] && run(async () => {
        await window.woflLoadXlsx();
        const found = fromWorkbook(XLSX.read(await file.files[0].arrayBuffer()), label, staff);
        Object.assign(plan.batch, found.batch); await save();
        return `${Object.keys(found.batch).length} employees set from sheet “${found.sheet}”.`;
      }) });
      const accounts = desk.setup().accounts.map(a => a.name);
      const [al, account] = field('Cash salaries are paid from', '', ['', ...accounts]);
      account.value = saved.cashAccount || accounts.find(a => /cash/i.test(a)) || '';
      account.onchange = () => { saved.cashAccount = account.value; state.textContent = 'Not saved yet'; };
      totals.append(table());
      box.replaceChildren(section(`Cash plan for ${label}`, h('div', { className: 'pr-toolbar' }, button('Save plan', () => run(async () => { await save(); return 'Plan saved and sent to the cashflow.'; }), 'main'),
        button('Import from salary workbook', () => file.click()), file, state), h('div', { className: 'pr-toolbar' }, al), totals),
        section('Who is paid in which batch', grid([['Employee', r => r.name], ['Cost branch', branchPick], ['Salary (AED)', r => money(r.amount) + (r.estimate ? ' est.' : ''), 1], ['Batch', pick]], listed()),
          h('p', { className: 'pr-plan' }, 'Assign a cost branch before saving a batched employee. The assignment is written back to the employee profile, carried into the payslip and shown in the branch payroll cost summary.')));
    })().catch(e => box.replaceChildren(h('p', { role: 'alert' }, e.message)));
    return box;
  }

  const api = { ref, entries, changes, cashEntries, summary, forMonth, fromWorkbook, view };
  if (typeof module !== 'undefined') module.exports = api; else window.WoflPlan = api;
})();
