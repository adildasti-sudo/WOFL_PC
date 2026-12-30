/* UAE Wage Protection System salary file (SIF): one EDR line per employee, an EVP line after it when there is variable pay, and one SCR line last. */
(() => {
  const FIXED = ['Basic salary', 'Housing allowance', 'Transport allowance', 'Other allowance'];
  const cents = n => Math.round((+n || 0) * 100);
  const aed = c => (c / 100).toFixed(2);
  const clean = v => String(v ?? '').replace(/[\s-]/g, '').toUpperCase();

  // IBAN check digits (ISO 7064 MOD 97-10)
  const ibanOk = v => /^AE\d{21}$/.test(v) && [...v.slice(4) + v.slice(0, 4)]
    .reduce((r, ch) => { const n = parseInt(ch, 36); return (r * (n > 9 ? 100 : 10) + n) % 97; }, 0) === 1;

  // the bank inside a UAE IBAN and the routing code must be the same bank
  const BANKS = { '003': '600310101', '026': '202620103', '033': '203320101', '034': '703420114', '035': '803510106', '053': '105310101' };
  const wrongBank = (account, agent) => account.startsWith('AE') && /^\d{9}$/.test(agent) && BANKS[account.slice(4, 7)] && BANKS[account.slice(4, 7)] !== agent;

  const employerProblems = c => [
    /^\d{1,13}$/.test(clean(c.employer_id)) && +clean(c.employer_id) ? '' : 'Employer ID (MOHRE establishment number, up to 13 digits)',
    /^\d{9}$/.test(clean(c.routing_code)) ? '' : 'Employer bank routing code (9 digits)',
    ibanOk(clean(c.iban)) ? '' : 'Employer bank IBAN (the account the salaries are debited from)'].filter(Boolean);

  // the creation date and time must be the same in the file name and the SCR line; UAE time
  const stamp = now => {
    const t = new Date(now.getTime() + 4 * 3600e3).toISOString();
    return { date: t.slice(0, 10), time: t.slice(11, 19).replace(/:/g, '') };
  };

  /* month: 'YYYY-MM'. company: { employer_id, routing_code, iban }. slips: payslips of that month. staff: pay_employees rows. */
  function build({ company, month, slips, staff, now = new Date() }) {
    const days = new Date(Date.UTC(+month.slice(0, 4), +month.slice(5), 0)).getUTCDate();
    const lines = [], included = [], skipped = [];
    let total = 0;
    for (const s of slips) {
      const e = staff.find(x => x.employee_code === s.employee_code) || {};
      const id = clean(e.mol_id), agent = clean(e.routing_code), account = clean(e.iban), net = cents(s.part ?? s.net);
      const why = [
        /^\d{14}$/.test(id) ? '' : 'MOHRE person ID must be 14 digits',
        /^\d{9}$/.test(agent) ? '' : 'bank routing code must be 9 digits',
        !account ? 'IBAN or card number is missing' : account.startsWith('AE') ? (ibanOk(account) ? '' : 'IBAN is wrong') : /^\d{6,23}$/.test(account) ? '' : 'account or card number is wrong',
        wrongBank(account, agent) ? 'routing code is for a different bank than the IBAN' : '',
        net > 0 ? '' : 'net pay is zero'].filter(Boolean);
      if (why.length) { skipped.push({ code: s.employee_code, name: s.employee_name, why: why.join(', ') }); continue; }

      // someone who joined during the month is paid from the joining date, and those earlier days are not unpaid leave
      const joined = e.join_date && e.join_date.slice(0, 7) === month ? +e.join_date.slice(8) : 1;
      const leave = Math.min(days - joined + 1, Math.ceil(Math.max(0, (+s.lop_days || 0) - (joined - 1))));
      const extra = s.earnings.filter(l => !FIXED.includes(l.label)).reduce((t, l) => t + cents(l.amount), 0);
      // a part payment (s.part, after s.before) takes the fixed pay first, then the variable pay, so nothing is reported twice
      const all = Math.max(0, Math.min(extra, cents(s.net))), before = cents(s.before);
      const fixed = Math.max(0, Math.min(net, cents(s.net) - all - before)), variable = net - fixed, used = Math.max(0, before - (cents(s.net) - all));
      lines.push(['EDR', id, agent, account.padStart(23, '0'), `${month}-${String(joined).padStart(2, '0')}`, `${month}-${days}`, days - joined + 1, aed(fixed), aed(variable), leave]);
      // housing, conveyance, medical, passage, overtime, other allowances, leave encashment
      const sum = label => s.earnings.filter(l => l.label === label).reduce((t, l) => t + cents(l.amount), 0);
      const passage = Math.min(Math.max(0, sum('Air ticket') - used), variable);
      const encashed = Math.min(Math.max(0, sum('Leave salary') - Math.max(0, used - sum('Air ticket'))), variable - passage);
      if (variable) lines.push(['EVP', id, agent, '0.00', '0.00', '0.00', aed(passage), '0.00', aed(variable - passage - encashed), aed(encashed)]);
      total += net;
      included.push({ code: s.employee_code, name: s.employee_name, net: net / 100 });
    }
    const employer = clean(company.employer_id).padStart(13, '0'), { date, time } = stamp(now);
    lines.push(['SCR', employer, clean(company.routing_code), date, time.slice(0, 4), month.slice(5) + month.slice(0, 4), included.length, aed(total), 'AED', clean(company.iban)]);
    return { name: `${employer}${date.slice(2).replace(/-/g, '')}${time}.SIF`, text: lines.map(l => l.join(',')).join('\r\n'), total: total / 100, included, skipped };
  }

  // staff paid in cash carry a CASH- employee ID and never go to the bank
  const isCash = code => /^CASH-/i.test(code || '');

  // one file per employer MOL ID. A paid payslip keeps the employer it was paid under.
  function split({ employers, month, slips, staff, now }) {
    const of = s => s.employer || (staff.find(x => x.employee_code === s.employee_code) || {}).employer;
    const known = new Set(employers.map(c => c.id));
    const bank = slips.filter(s => !isCash(s.employee_code));
    return {
      cash: slips.filter(s => isCash(s.employee_code)).map(s => ({ code: s.employee_code, name: s.employee_name, net: +s.net || 0 })),
      files: employers.map(employer => ({ employer, slips: bank.filter(s => of(s) === employer.id) })).filter(x => x.slips.length)
        .map(({ employer, slips: mine }) => ({ employer, ...build({ company: employer, month, slips: mine, staff, now }) })),
      unassigned: bank.filter(s => !known.has(of(s))).map(s => ({ code: s.employee_code, name: s.employee_name }))
    };
  }

  const api = { build, split, employerProblems, ibanOk, isCash };
  if (typeof module !== 'undefined') module.exports = api; else window.WoflSif = api;
})();
