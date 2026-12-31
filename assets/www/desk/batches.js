/* Salary payment batches: pick who is paid from the money available, in full or in part, by WPS, cash or bank transfer. */
(() => {
  const METHODS = ['WPS', 'Cash', 'Bank transfer'];
  const cents = n => Math.round((+n || 0) * 100);

  // what is still unpaid, and what is not yet in any batch. A payslip marked paid owes nothing.
  const state = (s, lines) => {
    const mine = lines.filter(l => l.payslip_id === s.id), add = list => list.reduce((t, l) => t + cents(l.amount), 0);
    const paid = s.paid_at ? cents(s.net) : add(mine.filter(l => l.paid_at));
    const free = s.paid_at ? 0 : cents(s.net) - add(mine);
    return { paid: paid / 100, balance: (cents(s.net) - paid) / 100, free: free / 100 };
  };
  // smallest amounts first, so the most people are paid in full; whoever comes next gets the rest
  const fill = (available, rows) => {
    let left = Math.max(0, cents(available));
    const out = {};
    for (const r of [...rows].sort((a, b) => a.free - b.free || a.name.localeCompare(b.name))) {
      const take = Math.min(left, cents(r.free));
      if (take) out[r.id] = take / 100;
      left -= take;
    }
    return out;
  };
  // each batch line as a payslip for the salary file: its part, and what earlier lines already covered
  const sifSlips = (batch, slips, lines) => batch.filter(l => l.method === 'WPS').map(l => ({ ...slips.find(s => s.id === l.payslip_id), paid_at: l.paid_at,
    part: +l.amount, before: lines.filter(x => x.payslip_id === l.payslip_id && x.batch < l.batch).reduce((t, x) => t + cents(x.amount), 0) / 100 }));

  function view({ h, ok, pc, field, money, today, button, confirmButton, section, grid, drawer, run, list, lines, slips, isCash, employerOf, staff, sifPanel, month, runType, desk, editSlip, pay }) {
    const period = month + '-01', mine = lines.filter(l => l.period === period && l.run === runType);
    const slip = id => slips.find(s => s.id === id) || {}, sum = rows => rows.reduce((t, l) => t + cents(l.amount), 0) / 100;
    const open = list.map(s => ({ id: s.id, name: s.employee_name, code: s.employee_code, free: state(s, lines).free })).filter(r => r.free > 0);

    const create = async () => {
      // the plan is a convenience: a batch can still be made by hand if it cannot be read
      const got = desk && runType === 'Salary' ? await desk.sb.from('cd_setup').select('*').eq('key', 'salary_plan') : null;
      const plan = got?.data?.[0] ? window.WoflPlan.forMonth(got.data[0].value, month).batch : {};
      const [al, available] = field('Cash available today (AED)', 'number'); available.step = '0.01';
      const total = h('p', { role: 'status' });
      const rows = open.map(r => {
        const e = staff.find(x => x.employee_code === r.code) || {};
        const s = slip(r.id), bonusDue = Math.min(Math.max(0, +((s.earnings || []).find(x => x.label === 'Bonus / adjustment') || {}).amount || 0), r.free);
        const amount = h('input', { type: 'number', step: '0.01', min: '0', max: r.free, ariaLabel: `Salary transfer for ${r.name}`, oninput: () => show() });
        const bonus = bonusDue ? h('input', { type: 'number', step: '0.01', min: '0', max: bonusDue, value: bonusDue, ariaLabel: `Bonus / adjustment transfer for ${r.name}`, oninput: () => show() }) : null;
        amount.value = bonusDue ? Math.max(0, r.free - bonusDue) : '';
        const method = h('select', { ariaLabel: `Method for ${r.name}` }, (isCash(r.code) ? METHODS.slice(1) : METHODS).map(m => h('option', { value: m }, m)));
        method.value = isCash(r.code) ? 'Cash' : employerOf(e.employer) ? 'WPS' : 'Bank transfer';
        return { ...r, amount, bonus, bonusDue, method };
      });
      const show = () => {
        const used = rows.reduce((t, r) => t + cents(r.amount.value) + cents(r.bonus?.value), 0);
        total.textContent = `In this batch: AED ${money(used / 100)}` + (available.value ? `. Left from available: AED ${money((cents(available.value) - used) / 100)}` : '');
      };
      const auto = () => { const f = fill(available.value, rows); for (const r of rows) { const v = f[r.id] || 0; if (r.bonus) r.bonus.value = r.bonusDue ? Math.min(r.bonusDue, v) : ''; r.amount.value = r.bonusDue ? Math.max(0, v - r.bonusDue) : (v || ''); } show(); };
      const planned = [...new Set(rows.map(r => plan[r.code]).filter(Boolean))].sort().map(n => button(`Planned batch ${n}`, () => {
        for (const r of rows) {
          const v = plan[r.code] === n ? r.free : 0;
          if (r.bonus) r.bonus.value = v ? Math.min(r.bonusDue, v) : '';
          r.amount.value = v ? (r.bonusDue ? Math.max(0, v - r.bonusDue) : v) : '';
        }
        show();
      }));
      show();
      drawer('New payment batch', [al, button('Fill from available', auto), h('div', { className: 'pr-toolbar' }, planned), h('p', { className: 'pr-note' }, 'Fills the smallest balances first. Change any amount or method; leave blank to leave someone out.'), total,
        ...rows.map(r => h('fieldset', {}, h('legend', {}, `${r.name}, AED ${money(r.free)} to pay`),
          h('label', {}, 'Salary transfer', r.amount),
          r.bonus ? h('label', { className: 'pr-note' }, 'Separate Bonus / adjustment', r.bonus) : '',
          r.bonus ? h('small', { className: 'pr-note' }, 'This amount is always a separate bank transfer and gets its own matching reference.') : '',
          h('label', {}, 'Payment method', r.method)))],
        button('Create batch', () => run(async () => {
          const picked = rows.flatMap(r => {
            const salary = cents(r.amount.value), bonus = cents(r.bonus?.value);
            if (salary + bonus > cents(r.free)) throw new Error(`${r.name}: payment is more than the amount left to pay.`);
            const out = [];
            if (salary) out.push({ payslip_id: r.id, method: r.method.value, amount: salary / 100, payment_kind: 'Salary' });
            if (bonus) out.push({ payslip_id: r.id, method: 'Bank transfer', amount: bonus / 100, payment_kind: 'Bonus / adjustment' });
            return out;
          });
          if (!picked.length) throw new Error('Enter at least one amount.');
          const n = ok(await pc.rpc('pay_batch_create', { p_period: period, p_run: runType, p_lines: picked }));
          return `Batch ${n} created. Send the money, then mark it paid.`;
        }), 'main'));
    };

    const box = n => {
      const batch = mine.filter(l => l.batch === n), unpaid = batch.filter(l => !l.paid_at);
      const [dl, date] = field('Payment date', 'date'); date.value = today();
      const excel = async () => {
        await window.woflLoadXlsx();
        const book = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([['ID', 'Name', 'Method', 'Bank', 'IBAN', 'Amount', 'Net salary', 'Paid on'],
          ...batch.map(l => { const s = slip(l.payslip_id), e = staff.find(x => x.employee_code === s.employee_code) || {};
            return [s.employee_code, s.employee_name, l.method, e.bank || '', e.iban || '', +l.amount, +s.net, l.paid_at || '']; })]), 'Batch');
        XLSX.writeFile(book, `WOFL-payroll-${month}${runType === 'Separate' ? '-separate' : ''}-batch-${n}.xlsx`);
      };
      const totals = METHODS.map(m => [m, sum(batch.filter(l => l.method === m))]).filter(x => x[1]).map(([m, v]) => `${m} ${money(v)}`).join(', ');
      return section(`Batch ${n}: AED ${money(sum(batch))} (${unpaid.length ? unpaid.length === batch.length ? 'not paid' : 'partly paid' : 'paid'})`, h('p', {}, totals),
        grid([['Employee', l => slip(l.payslip_id).employee_name], ['Transfer', l => l.payment_kind || 'Salary'], ['Reference', l => l.transfer_ref || 'Assigned when created'], ['Method', l => l.method],
          ...pay.map(([, label]) => [label, l => money((slip(l.payslip_id).earnings.find(x => x.label === label) || {}).amount || 0), 1]),
          ['Net pay', l => money(slip(l.payslip_id).net), 1], ['Amount', l => money(l.amount), 1], ['Paid on', l => l.paid_at || '—'],
          ['Salary', l => button(l.paid_at ? 'View' : 'Edit', () => editSlip(slip(l.payslip_id)))],
          ['', l => l.paid_at ? confirmButton('Undo', async () => { ok(await pc.from('pay_lines').update({ paid_at: null }).eq('id', l.id)); })
            : confirmButton('Remove', async () => { ok(await pc.from('pay_lines').delete().eq('id', l.id)); })]], batch),
        h('div', { className: 'pr-toolbar' }, batch.some(l => l.method === 'WPS') ? button('WPS SIF file', () => sifPanel(sifSlips(batch, slips, lines))) : '', button('Batch list (Excel)', excel),
          unpaid.length ? [dl, confirmButton(`Process batch ${n}`, async () => {
            if (!date.value) throw new Error('Choose the payment date.');
            ok(await pc.from('pay_lines').update({ paid_at: date.value }).in('id', unpaid.map(l => l.id)));
          }, 'main')] : ''));
    };

    return [open.length ? h('div', { className: 'pr-action' }, h('div', {}, h('b', {}, `AED ${money(open.reduce((t, r) => t + cents(r.free), 0) / 100)} is not yet in a batch`),
      h('small', {}, `${open.length} payslip(s)`)), button('New payment batch', create, 'main')) : '',
      ...[...new Set(mine.map(l => l.batch))].sort((a, b) => a - b).map(box)];
  }

  const api = { state, fill, sifSlips, view };
  if (typeof module !== 'undefined') module.exports = api; else window.WoflBatches = api;
})();
