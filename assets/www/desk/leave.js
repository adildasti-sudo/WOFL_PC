/* Annual leave ledger: 30 days a year, earned at 2.5 a completed month, net of leave paid.
   FDL 33/2021 Art. 29(1); the monthly rate is company practice (Art. 65 allows more generous terms). */
(() => {
  const step = (d, n) => { const [y, m, day] = d.split('-').map(Number), last = new Date(Date.UTC(y + n, m, 0)).getUTCDate();
    return new Date(Date.UTC(y + n, m - 1, Math.min(day, last))).toISOString().slice(0, 10); };
  const months = (from, to) => { const a = new Date(from), b = new Date(to);
    return Math.max(0, (b.getUTCFullYear() - a.getUTCFullYear()) * 12 + b.getUTCMonth() - a.getUTCMonth() - (b.getUTCDate() < a.getUTCDate() ? 1 : 0)); };
  const paid = s => s === 'Paid' ? 30 : s === 'Part paid' ? 15 : 0;
  // records: one employee's leave salary rows. Years run from one due date to the next.
  // Years before the first record are treated as settled.
  function ledger(records, join, on, exit) {
    const rows = records.filter(r => r.kind === 'Leave salary' && r.due_date).sort((a, b) => a.due_date.localeCompare(b.due_date));
    let anchor = rows.at(-1);
    if (!anchor) { if (!join) return null; anchor = { due_date: join, year_no: 0, employee_code: records[0]?.employee_code }; }
    const all = [...rows];
    for (let n = 1; ; n++) { // add the years that have started since the last record
      const due = step(anchor.due_date, n);
      if (step(due, -1) >= on) break;
      all.push({ employee_code: anchor.employee_code, kind: 'Leave salary', year_no: anchor.year_no + n, due_date: due, amount: null, status: due <= on ? 'Pending' : 'Accruing', note: '' });
    }
    let balance = 0;
    const years = all.filter(r => r.status !== 'Exit').map(r => {
      const start = step(r.due_date, -1), running = r.due_date > on;
      let earned = 30;
      if (running) {
        const m = months(start, on);
        earned = start >= on ? 0 : 2.5 * m;
        if (exit && start < on) { const x = new Date(start); x.setUTCMonth(x.getUTCMonth() + m); earned += 2.5 * Math.max(0, Math.min(1, (Date.parse(on) - x) / 864e5 / 30)); }
      }
      const days = Math.round((earned - paid(r.status)) * 100) / 100;
      balance += days;
      return { ...r, running, earned, days, status: running && r.status === 'Pending' ? 'Accruing' : r.status };
    });
    return { years, balance: Math.round(balance * 100) / 100 };
  }
  if (typeof module !== 'undefined') module.exports = ledger; else window.WoflLeave = ledger;
})();
