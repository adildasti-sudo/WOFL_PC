/* Leave salary and air ticket provisions, and what has since been paid out of them.
   Leave salary is basic plus accommodation: a year's leave is one month of it, so a month earns a twelfth. */
(() => {
  const cents = n => Math.round((+n || 0) * 100);
  const monthEnd = m => new Date(Date.UTC(+m.slice(0, 4), +m.slice(5), 0)).toISOString().slice(0, 10);
  const full = e => cents(e.basic) + cents(e.housing);
  const totals = rows => ({ rows, leave: rows.reduce((t, r) => t + cents(r.leave), 0) / 100, ticket: rows.reduce((t, r) => t + cents(r.ticket), 0) / 100 });

  function monthly(staff, month) {
    const end = monthEnd(month), days = +end.slice(8);
    return totals(staff.filter(e => e.active && (!e.join_date || e.join_date <= end)).map(e => {
      const share = e.join_date && e.join_date.slice(0, 7) === month ? (days - +e.join_date.slice(8) + 1) / days : 1;
      return { code: e.employee_code, name: e.employee_name, leave: Math.round(full(e) * share / 12) / 100, ticket: Math.round(cents(e.ticket_amount) * share / 12) / 100 };
    }));
  }
  // what was already owed when the first provision month began
  function opening(staff, records, leaveLedger, month) {
    const before = new Date(Date.parse(month + '-01') - 864e5).toISOString().slice(0, 10);
    return totals(staff.filter(e => e.active).map(e => {
      const mine = records.filter(r => r.employee_code === e.employee_code), book = leaveLedger(mine, e.join_date, before);
      const tickets = mine.filter(r => r.kind === 'Ticket' && ['Pending', 'Part paid'].includes(r.status) && r.due_date <= before);
      return { code: e.employee_code, name: e.employee_name, leave: Math.round(full(e) * Math.max(0, book?.balance || 0) / 30) / 100,
        ticket: tickets.reduce((t, r) => t + cents(r.amount ?? e.ticket_amount), 0) / 100 };
    }));
  }
  // leave salary and tickets paid through a pay run since the provisions began
  function paid(slips, since) {
    const of = (s, label) => s.earnings.filter(l => l.label === label).reduce((t, l) => t + cents(l.amount), 0) / 100;
    return slips.filter(s => s.paid_at && s.paid_at >= since).map(s => ({ id: s.id, day: s.paid_at, name: s.employee_name, leave: of(s, 'Leave salary'), ticket: of(s, 'Air ticket') }))
      .filter(r => r.leave || r.ticket).sort((a, b) => a.day.localeCompare(b.day) || String(a.id).localeCompare(String(b.id)));
  }
  const api = { monthly, opening, paid, monthEnd };
  if (typeof module !== 'undefined') module.exports = api; else window.WoflProvision = api;
})();
