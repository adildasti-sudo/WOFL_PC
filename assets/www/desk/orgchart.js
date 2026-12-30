/* Organisation chart: who reports to whom, from pay_employees.reports_to (the manager's employee ID). */
(() => {
  function tree(staff) {
    const active = staff.filter(e => e.active), codes = new Set(active.map(e => e.employee_code));
    const boss = e => e.reports_to && e.reports_to !== e.employee_code && codes.has(e.reports_to) ? e.reports_to : null;
    const seen = new Set();
    const node = e => { seen.add(e.employee_code); return { e, team: active.filter(x => boss(x) === e.employee_code).map(node) }; };
    const tops = active.filter(e => !boss(e)).map(node);
    return {
      roots: tops.filter(n => n.team.length), alone: tops.filter(n => !n.team.length).map(n => n.e),
      // anyone not reached from the top reports, directly or indirectly, back to themselves
      loop: active.filter(e => !seen.has(e.employee_code))
    };
  }
  const api = { tree };
  if (typeof module !== 'undefined') module.exports = api; else window.WoflOrg = api;
})();
