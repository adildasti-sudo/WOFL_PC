/* Payroll -> Batch plan: decide ahead who is paid in which batch, against the cash expected. */
(() => {
  const COUNT = [1, 2, 3, 4, 5, 6], cents = n => Math.round((+n || 0) * 100);
  // rows: [{ batch, amount }]. A batch of 0 is on hold. "after" is cash left (or short) once that batch is paid.
  const summary = (rows, cash = {}) => {
    let left = 0;
    return COUNT.map(n => {
      const mine = rows.filter(r => +r.batch === n), need = mine.reduce((t, r) => t + cents(r.amount), 0);
      left += cents(cash[n]) - need;
      return { n, people: mine.length, need: need / 100, after: left / 100 };
    }).filter(b => b.people || cents(cash[b.n]));
  };
  // a month with no plan of its own starts from the latest earlier one
  const forMonth = (saved, month) => {
    const months = saved.months || {}, last = Object.keys(months).filter(m => m < month).sort().pop();
    return months[month] ? structuredClone(months[month]) : { batch: { ...months[last]?.batch }, cash: {}, date: {} };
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

  function view({ h, money, button, section, grid, stat, run, desk, month, label, staff, slips }) {
    const box = h('div', {}, h('p', {}, 'Loading the plan…'));
    const rows = staff.filter(e => e.active).map(e => {
      const slip = slips.find(s => s.employee_code === e.employee_code && s.period === month + '-01' && (s.run || 'Salary') === 'Salary');
      return { code: e.employee_code, name: e.employee_name, estimate: !slip,
        amount: slip ? +slip.net : ['basic', 'housing', 'transport', 'other'].reduce((t, k) => t + cents(e[k]), 0) / 100 };
    });
    (async () => {
      const { data, error } = await desk.sb.from('cd_setup').select('*').eq('key', 'salary_plan');
      if (error) throw error;
      const saved = data[0]?.value || {}, plan = forMonth(saved, month), totals = h('div', {});
      const save = () => desk.saveSetup('salary_plan', { ...saved, months: { ...saved.months, [month]: plan } });
      const input = (type, value, aria, set) => h('input', { type, value: value ?? '', ariaLabel: aria, step: '0.01', onchange: e => { set(e.target.value); changed(); } });
      const state = h('span', { className: 'pr-plan', role: 'status' });
      const changed = () => { state.textContent = 'Not saved yet'; totals.replaceChildren(table()); };
      const table = () => {
        const list = rows.map(r => ({ ...r, batch: plan.batch[r.code] || 0 })), sum = summary(list, plan.cash);
        const held = list.filter(r => !r.batch).reduce((t, r) => t + cents(r.amount), 0) / 100;
        const need = sum.reduce((t, b) => t + cents(b.need), 0), cash = sum.reduce((t, b) => t + cents(plan.cash[b.n]), 0), gap = cash - need;
        return h('div', {}, h('div', { className: 'pr-stats' }, stat('Planned salaries', 'AED ' + money(need / 100), `${list.filter(r => r.batch).length} employees`),
          stat('Cash expected', money(cash / 100), 'All batches'), stat(gap < 0 ? 'Short' : 'Left over', money(Math.abs(gap) / 100), 'Cash less salaries'),
          stat('On hold', money(held), `${list.filter(r => !r.batch).length} employees`)), grid([['Batch', b => `Batch ${b.n} (${b.people})`], ['Salaries', b => money(b.need), 1],
          ['Planned date', b => input('date', plan.date[b.n], `Date for batch ${b.n}`, v => { plan.date[b.n] = v; })],
          ['Cash expected by then', b => input('number', plan.cash[b.n], `Cash for batch ${b.n}`, v => { plan.cash[b.n] = +v || 0; }), 1],
          ['Left / short', b => h('b', { className: b.after < 0 ? 'eos-short' : '' }, (b.after < 0 ? 'Short ' : '') + money(Math.abs(b.after))), 1]], sum),
          h('p', { className: 'pr-plan' }, 'Unused cash carries to the next batch.'));
      };
      const pick = r => {
        const s = h('select', { ariaLabel: `Batch for ${r.name}`, onchange: () => { plan.batch[r.code] = +s.value; changed(); } },
          [0, ...COUNT].map(n => h('option', { value: n }, n ? `Batch ${n}` : 'Hold')));
        s.value = plan.batch[r.code] || 0; return s;
      };
      const file = h('input', { type: 'file', accept: '.xlsx', hidden: true, ariaLabel: 'Import batches from the salary workbook', onchange: () => file.files[0] && run(async () => {
        const found = fromWorkbook(XLSX.read(await file.files[0].arrayBuffer()), label, staff);
        Object.assign(plan.batch, found.batch); await save();
        return `${Object.keys(found.batch).length} employees set from sheet “${found.sheet}”.`;
      }) });
      totals.append(table());
      box.replaceChildren(section(`Cash plan for ${label}`, h('div', { className: 'pr-toolbar' }, button('Save plan', () => run(async () => { await save(); return 'Plan saved.'; }), 'main'),
        button('Import from salary workbook', () => file.click()), file, state), totals),
        section('Who is paid in which batch', grid([['Employee', r => r.name], ['Salary (AED)', r => money(r.amount) + (r.estimate ? ' est.' : ''), 1], ['Batch', pick]], rows),
          h('p', { className: 'pr-plan' }, '“est.” is the monthly package, used until the pay run exists. A new month starts with the last month’s batches.')));
    })().catch(e => box.replaceChildren(h('p', { role: 'alert' }, e.message)));
    return box;
  }

  const api = { summary, forMonth, fromWorkbook, view };
  if (typeof module !== 'undefined') module.exports = api; else window.WoflPlan = api;
})();
