/* Management reports. Each returns { head, rows: [{ c, d }], total, note }; a cell with d[i] drills down. */
(() => {
  const r2 = v => Math.round((+v || 0) * 100) / 100 || 0;
  const add = (list, f) => r2(list.reduce((t, x) => t + (+f(x) || 0), 0));
  const group = (list, key) => list.reduce((m, x) => m.set(key(x), [...(m.get(key(x)) || []), x]), new Map());
  const pct = (a, b) => b ? r2(a / b * 100) : 0;
  const row = (c, d, strong) => ({ c, d, strong });

  // c = what the report screen gives: dates, books ledger and data
  function reports(c) {
    const model = (head, rows, extra = {}) => ({ head, rows, ...extra });
    const totals = (rows, from = 1) => ['Total', ...rows[0]?.c.slice(1).map((_, i) => add(rows, x => x.c[i + 1])) || []];
    const period = () => {
      const b = c.ledger(), before = b.prior(c.from()), t = b.at(c.to()).t, keys = Object.keys(t.costs);
      const found = parts => b.list(parts, c.to(), before);
      const value = parts => add(found(parts), p => p[1]);
      return { t, keys, found, value };
    };
    const cell = (p, title, parts) => [p.value(parts), () => c.entries(title, p.found(parts))];

    const sales = () => c.sales().filter(s => s.day >= c.from() && s.day <= c.to()).flatMap(s => Object.entries(s.amounts).map(([channel, v]) => ({ day: s.day, branch: s.branch || 'Main', channel, v: +v || 0 }))).filter(x => x.v);
    const salesList = (title, list) => model(['Date', 'Branch', 'Channel', 'AED'], [...list].sort((a, b) => b.day.localeCompare(a.day)).map(x => row([c.nice(x.day), x.branch, x.channel, x.v])), { title, total: ['Total', '', '', add(list, x => x.v)] });

    const msales = () => {
      const all = sales(), branches = [...new Set(all.map(x => x.branch))].sort();
      const rows = [...group(all, x => x.channel)].map(([name, list]) => {
        const parts = branches.map(b => list.filter(x => x.branch === b));
        return row([name, ...parts.map(l => add(l, x => x.v)), add(list, x => x.v), pct(add(list, x => x.v), add(all, x => x.v))],
          Object.fromEntries([...parts, list].map((l, i) => [i + 1, () => salesList(`${name} · ${branches[i] || 'All branches'}`, l)])));
      }).sort((a, b) => b.c.at(-2) - a.c.at(-2));
      return model(['Channel', ...branches, 'Total', '% of sales'], rows, { total: rows.length ? totals(rows) : null });
    };

    const mbudget = () => {
      const p = period(), months = c.budget().filter(b => b.day.slice(0, 7) >= c.from().slice(0, 7) && b.day <= c.to());
      const plan = name => add(months.filter(b => b.line === name), b => b.amount);
      const names = [...new Set([...p.keys, ...months.map(b => b.line)])].filter(n => !['Sales', 'Commission', 'Capex', 'Owner funding', 'Loans (net in)'].includes(n)).sort();
      const make = (name, parts, budget, sign) => {
        const [actual, open] = cell(p, name, parts), diff = r2((actual - budget) * sign);
        return row([name, budget, actual, diff, pct(actual, budget)], { 2: open });
      };
      const rows = [make('Sales', [['revenue', 1]], plan('Sales'), 1), make('Commission', [['commission', 1]], plan('Commission'), -1),
        ...names.map(n => make(n, [['cost:' + n, 1]], plan(n), -1)).filter(x => x.c[1] || x.c[2])];
      return model(['Line', 'Budget', 'Actual', 'Better (worse)', '% of budget'], rows, { note: 'Budget is for whole months; actuals are for the chosen dates.' });
    };

    const mtrend = () => {
      const b = c.ledger(), rows = [];
      for (let m = c.from().slice(0, 7); m <= c.to().slice(0, 7) && rows.length < 36;) {
        const next = new Date(Date.UTC(+m.slice(0, 4), +m.slice(5), 1)).toISOString().slice(0, 7);
        const from = m + '-01' > c.from() ? m + '-01' : c.from(), end = c.dayBefore(next + '-01'), to = end < c.to() ? end : c.to();
        const before = b.prior(from), keys = Object.keys(b.at(to).t.costs), income = Object.keys(b.at(to).t.income);
        const found = parts => b.list(parts, to, before), label = m;
        const get = (title, parts) => [add(found(parts), x => x[1]), () => c.entries(`${title} ${label}`, found(parts))];
        const s = get('Sales', [['revenue', 1]]), f = get('Commission', [['commission', 1]]), k = get('Costs', keys.map(n => ['cost:' + n, 1])), o = get('Other income', income.map(n => ['income:' + n, 1]));
        const profit = r2(s[0] - f[0] - k[0] + o[0]);
        rows.push(row([label, s[0], f[0], k[0], o[0], profit, pct(profit, s[0])], { 1: s[1], 2: f[1], 3: k[1], 4: o[1] }));
        m = next;
      }
      return model(['Month', 'Sales', 'Commission', 'Costs', 'Other income', 'Net profit', 'Margin %'], rows);
    };

    const mcash = () => {
      const bank = c.bank().filter(b => b.day <= c.to());
      const rows = c.accounts().map(a => {
        const mine = bank.filter(b => b.account === a.name), before = mine.filter(b => b.day < c.from()), now = mine.filter(b => b.day >= c.from());
        const open = r2((+a.opening || 0) + add(before, b => b.money_in) - add(before, b => b.money_out)), inn = add(now, b => b.money_in), out = add(now, b => b.money_out);
        const show = () => c.entries(a.name, now.map(b => [b, (+b.money_in || 0) - (+b.money_out || 0)]));
        return row([a.name, open, inn, out, r2(open + inn - out)], { 2: show, 3: show });
      });
      return model(['Account', 'Opening', 'Money in', 'Money out', 'Closing'], rows, { total: rows.length ? totals(rows) : null });
    };

    const mforecast = () => model(['Month', 'Opening cash', 'Sales receipts', 'Funding', 'Cheques', 'Bills', 'Other', 'Closing cash'],
      c.forecast().map(f => row([f.month, f.opening, f.sales, f.funding, f.cheques, f.bills, f.other, f.closing].map((v, i) => i ? r2(v) : v))),
      { note: 'From today, using pending cheques, unpaid bills and the budget. It does not follow the chosen dates.' });

    const mpayroll = () => {
      const w = c.wages();
      if (!w) return model(['Payroll'], [], { note: 'Sign in on the Admin page as admin to see payroll.' });
      const list = w.slips.filter(s => s.period.slice(0, 7) >= c.from().slice(0, 7) && s.period <= c.to());
      const paid = s => s.paid_at ? +s.net : add(w.lines.filter(l => l.payslip_id === s.id && l.paid_at), l => l.amount);
      const figures = l => [add(l, s => s.gross), add(l, s => s.total_deductions), add(l, s => s.net), add(l, paid), r2(add(l, s => s.net) - add(l, paid))];
      const heads = ['Gross', 'Deductions', 'Net', 'Paid', 'Unpaid'];
      const rows = [...group(list, s => s.period.slice(0, 7))].sort().map(([month, l]) => row([month, l.length, ...figures(l)], {
        1: () => model(['Employee', 'Run', ...heads], [...l].sort((a, b) => a.employee_name.localeCompare(b.employee_name)).map(s => row([s.employee_name, s.run || 'Salary', ...figures([s])])), { title: `Payroll register ${month}`, total: ['Total', '', ...figures(l)] }) }));
      return model(['Pay month', 'Payslips', ...heads], rows, { counts: [1], total: rows.length ? totals(rows) : null, note: 'Whole pay months. Press the number of payslips for the register.' });
    };

    const mpetty = () => {
      const list = (c.petty() || []).filter(x => x.t.txn_date >= c.from() && x.t.txn_date <= c.to());
      const detail = (title, l) => model(['Date', 'Paid by', 'Category', 'Notes', 'AED'], [...l].sort((a, b) => b.t.txn_date.localeCompare(a.t.txn_date)).map(x => row([c.nice(x.t.txn_date), x.t.employee_name || '', x.subcategory || x.category || 'Other', x.t.notes || '', r2(x.amount)])), { title, total: ['Total', '', '', '', add(l, x => x.amount)] });
      const by = (label, key) => [...group(list, key)].map(([name, l]) => row([`${label}: ${name}`, l.length, add(l, x => x.amount)], { 2: () => detail(name, l) })).sort((a, b) => b.c[2] - a.c[2]);
      const rows = [...by('Category', x => x.category || 'Other'), ...by('Branch', x => x.t.branch || 'Not set'), ...by('Person', x => x.t.employee_name || 'Not set')];
      return model(['Group', 'Entries', 'AED'], rows, { counts: [1], note: c.petty() ? `Total spent AED ${c.money(add(list, x => x.amount))}. The same money is shown by category, branch and person.` : 'Sign in on the Admin page as admin to see petty cash.' });
    };

    // card, delivery and cash sales against what has reached the bank
    const mdue = () => {
      const p = period(), t = p.t, start = c.openingDue();
      const rows = [['Opening amount due', [], start], ['Sales to date', [['revenue', 1]]], ['Less commission', [['commission', -1], ['expoFees', 1]]], ['Less received', [['receipts', -1]]]]
        .map(([name, parts, fixed]) => { const all = c.ledger().list(parts, c.to()), v = fixed ?? add(all, x => x[1]); return row([name, r2(v)], parts.length ? { 1: () => c.entries(name, all) } : null); });
      rows.push(row(['Still to come in', add(rows, x => x.c[1])], null, true));
      return model(['Sales money', 'AED'], rows, { note: 'Includes cash not yet banked. Balances up to the To date.' });
    };

    // one page of key figures; each opens the report behind it
    const mgmt = () => {
      const p = period(), k = p.keys.map(n => ['cost:' + n, 1]), inc = Object.keys(p.t.income).map(n => ['income:' + n, 1]);
      const s = p.value([['revenue', 1]]), f = p.value([['commission', 1]]), cost = p.value(k), profit = r2(s - f - cost + p.value(inc));
      const open = (make, title) => () => ({ ...make(), title });
      const line = (name, v, to, strong) => row([name, r2(v)], to && { 1: to }, strong);
      return model(['Key figure', 'AED'], [
        line('Sales', s, open(msales, 'Sales by channel and branch'), true), line('Commission', f, () => c.entries('Commission', p.found([['commission', 1]]))),
        line('Costs', cost, open(mbudget, 'Costs against budget')), line('Net profit', profit, open(mtrend, 'Month by month'), true),
        line('Cash and bank', p.t.cash, open(mcash, 'Cash position'), true), line('Sales money still to come in', p.t.receivables, open(mdue, 'Sales money due')),
        line('Bills and accruals unpaid', p.t.payables, () => c.other('ageing', 'Amounts owed')), line('Salaries owed', p.t.wagesDue, open(mpayroll, 'Payroll')),
        line('Owed for petty cash', p.t.pettyDue, open(mpetty, 'Petty cash'))], { note: 'Press a figure to see what is behind it.' });
    };
    return { mgmt, msales, mbudget, mtrend, mcash, mforecast, mdue, mpayroll, mpetty };
  }
  const LIST = [['mgmt', 'Management summary'], ['msales', 'Sales by channel and branch'], ['mbudget', 'Actual against budget'], ['mtrend', 'Month by month'], ['mcash', 'Cash position'], ['mforecast', 'Cash forecast'], ['mdue', 'Sales money due'], ['mpayroll', 'Payroll register'], ['mpetty', 'Petty cash analysis']];
  const api = { reports, LIST };
  if (typeof module !== 'undefined') module.exports = api; else window.WoflMgmt = api;
})();
