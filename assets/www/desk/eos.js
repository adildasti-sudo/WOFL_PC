/* Payroll -> End of service: UAE private-sector final settlement. Every line carries the law it applies.
   FDL = Federal Decree-Law 33/2021 (as amended), CR = Cabinet Resolution 1/2022. */
(() => {
  const DAY = 864e5, ms = d => Date.parse(d + 'T00:00:00Z'), iso = t => new Date(t).toISOString().slice(0, 10);
  const r2 = n => Math.round((+n || 0) * 100 + 1e-7) / 100, num = v => Math.max(0, +v || 0);
  const plusYears = (d, n) => { const x = new Date(ms(d)), m = x.getUTCMonth(); x.setUTCFullYear(x.getUTCFullYear() + n); if (x.getUTCMonth() !== m) x.setUTCDate(0); return x.getTime(); };
  const fmt = n => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  // id: label, who failed to serve notice by default, notice days, air ticket due
  const REASONS = {
    resign: ['Resignation', 'employee', 30, false], terminate: ['Terminated by employer', 'employer', 30, true],
    expiry: ['Contract expired, not renewed', '', 30, true], mutual: ['Mutual written agreement', '', 30, true],
    cause: ['Dismissed without notice (misconduct)', '', 0, false], breach: ['Employee left: employer breach', '', 0, true],
    medical: ['Medical unfitness', '', 30, true], closure: ['Business closure or economic reasons', 'employer', 30, true],
    probEmployer: ['Probation: ended by employer', 'employer', 14, true], probLeave: ['Probation: employee leaving the UAE', 'employee', 14, false],
    probMove: ['Probation: employee moving employer', 'employee', 30, false], death: ['Death of employee', '', 0, false],
    deathWork: ['Death from work injury or illness', '', 0, false],
  };
  const ARTICLE = { resign: 'FDL Art. 43', terminate: 'FDL Art. 43', expiry: 'FDL Art. 42(2)', mutual: 'FDL Art. 42(1)', cause: 'FDL Art. 44', breach: 'FDL Art. 45',
    medical: 'FDL Arts. 31(5), 46', closure: 'FDL Art. 42(7)-(8), CR Art. 25', probEmployer: 'FDL Art. 9(1)', probLeave: 'FDL Art. 9(4)', probMove: 'FDL Art. 9(3)', death: 'FDL Arts. 15, 42(5)', deathWork: 'FDL Arts. 15, 37(3)' };

  function calculate(f) {
    if (!f.join || !f.end) throw new Error('Enter the joining date and the last working day.');
    if (f.end < f.join) throw new Error('The last working day is before the joining date.');
    const basic = num(f.basic), wage = r2(basic + num(f.housing) + num(f.transport) + num(f.other));
    if (!basic) throw new Error('Enter the basic salary.');
    const calendar = Math.round((ms(f.end) - ms(f.join)) / DAY) + 1, unpaid = Math.min(calendar, num(f.unpaidDays)), served = calendar - unpaid;
    const stop = iso(ms(f.join) + served * DAY); // day after the last counted day
    let full = 0; while (plusYears(f.join, full + 1) <= ms(stop)) full++;
    const rest = Math.round((ms(stop) - plusYears(f.join, full)) / DAY), years = full + rest / 365;
    let months = full * 12; const j = new Date(ms(f.join)), s = new Date(ms(stop));
    if (!full) months = Math.max(0, (s.getUTCFullYear() - j.getUTCFullYear()) * 12 + s.getUTCMonth() - j.getUTCMonth() - (s.getUTCDate() < j.getUTCDate() ? 1 : 0));
    const dayBasic = basic / 30, dayWage = wage / 30, dead = f.reason === 'death' || f.reason === 'deathWork';
    const earn = [], cut = [];
    const add = (list, label, amount, how, law, why) => list.push({ label, amount: r2(amount), how, law, why });

    // 1. Gratuity
    const G = 'Gratuity', share = f.pattern === 'part' ? Math.min(100, num(f.partPct)) / 100 : 1;
    const none = f.national ? ['UAE national: covered by pension and social security, not this gratuity.', 'FDL Art. 51(1)']
      : f.pattern === 'temporary' ? ['Temporary work carries no end of service pay.', 'CR Art. 30(2)']
      : years < 1 ? ['Less than one year of continuous service (unpaid days excluded).', 'FDL Art. 51(2)-(4)'] : null;
    if (none) add(earn, G, 0, 'Not payable', none[1], none[0]);
    else {
      const first = Math.min(years, 5), beyond = Math.max(0, years - 5);
      add(earn, `${G}: first 5 years`, dayBasic * 21 * first * share, `${fmt(r2(dayBasic))} × 21 days × ${first.toFixed(4)} years${share < 1 ? ` × ${share * 100}%` : ''}`,
        share < 1 ? 'FDL Art. 51(2)(a), 52; CR Art. 30(1)' : 'FDL Art. 51(2)(a), 51(3), 51(5)', '21 days of last basic wage for each year, part years in proportion. Resignation or dismissal does not reduce it.');
      if (beyond) add(earn, `${G}: after 5 years`, dayBasic * 30 * beyond * share, `${fmt(r2(dayBasic))} × 30 days × ${beyond.toFixed(4)} years${share < 1 ? ` × ${share * 100}%` : ''}`,
        'FDL Art. 51(2)(b)', '30 days of last basic wage for each year above five.');
      const total = earn.reduce((t, l) => t + l.amount, 0), cap = wage * 24;
      if (total > cap) add(earn, `${G}: two-year ceiling`, cap - total, `Limited to 24 × ${fmt(wage)}`, 'FDL Art. 51(6)', 'Total gratuity cannot exceed two years’ wage.');
    }

    // 2. Salary and leave
    if (num(f.salaryDays)) add(earn, 'Unpaid salary', dayWage * num(f.salaryDays), `${fmt(r2(dayWage))} × ${num(f.salaryDays)} days (full wage)`, 'FDL Arts. 22, 53, 67', 'Wages earned and not yet paid. A month counts as 30 days.');
    const given = f.leaveBalance !== undefined && f.leaveBalance !== '';
    const accrued = years >= 1 ? 30 * years : months >= 6 ? 2 * months : 0, balance = Math.max(0, given ? +f.leaveBalance || 0 : accrued - num(f.leaveTaken));
    add(earn, 'Unused annual leave', dayBasic * balance, given ? `${balance.toFixed(2)} days unpaid${+f.leaveBalance < 0 ? ` (paid ${fmt(-f.leaveBalance)} days in advance)` : ''} × ${fmt(r2(dayBasic))} (basic)` : `${accrued.toFixed(2)} earned − ${num(f.leaveTaken)} taken = ${balance.toFixed(2)} days × ${fmt(r2(dayBasic))} (basic)`,
      'FDL Art. 29(1), 29(9); CR Art. 19(2)', accrued ? '30 days a year (2 days a month between 6 and 12 months), paid on basic salary.' : 'No statutory leave before six months of service.');

    // 3. Extra work
    const hour = basic / 240;
    if (num(f.otDay)) add(earn, 'Overtime (day)', hour * 1.25 * num(f.otDay), `${num(f.otDay)} h × ${fmt(r2(hour))} × 125%`, 'FDL Art. 19(2)', 'Normal hourly basic plus at least 25%. Hourly basic taken as basic ÷ 30 ÷ 8.');
    if (num(f.otNight)) add(earn, 'Overtime (10 pm to 4 am)', hour * 1.5 * num(f.otNight), `${num(f.otNight)} h × ${fmt(r2(hour))} × 150%`, 'FDL Art. 19(3)', 'Plus at least 50%. Does not apply to shift workers.');
    if (num(f.restDays)) add(earn, 'Rest days worked', (dayWage + dayBasic / 2) * num(f.restDays), `${num(f.restDays)} × (${fmt(r2(dayWage))} + 50% of ${fmt(r2(dayBasic))})`, 'FDL Art. 19(4)', 'Only where no substitute rest day was given.');
    if (num(f.holidays)) add(earn, 'Public holidays worked', (dayWage + dayBasic / 2) * num(f.holidays), `${num(f.holidays)} × (${fmt(r2(dayWage))} + 50% of ${fmt(r2(dayBasic))})`, 'FDL Art. 28(2)', 'Only where no substitute rest day was given.');

    // 4. Notice
    const nd = num(f.noticeUnserved), law = f.reason.startsWith('prob') ? 'FDL Art. 9(5)' : 'FDL Art. 43(3)-(4)';
    if (nd && f.noticeBy === 'employer') add(earn, 'Notice pay to employee', dayWage * nd, `${fmt(r2(dayWage))} × ${nd} days (full wage)`, law, 'The employer did not give the notice period, so it pays the wage for it.');
    if (nd && f.noticeBy === 'employee') add(cut, 'Notice pay owed by employee', dayWage * nd, `${fmt(r2(dayWage))} × ${nd} days (full wage)`, `${law}, 51(7)`, 'The employee did not serve the notice period.');

    // 5. Other dues
    if (f.reason === 'terminate' && num(f.unlawful)) add(earn, 'Unlawful termination compensation', Math.min(num(f.unlawful), wage * 3), `Entered ${fmt(num(f.unlawful))}, ceiling 3 × ${fmt(wage)}`, 'FDL Art. 47', 'Only if a court finds dismissal was for a valid complaint or claim. The court fixes the amount.');
    if (f.ticketDue && !f.newEmployer) add(earn, 'Return air ticket', num(f.ticket), num(f.ticket) ? 'Ticket cost entered' : 'Enter the ticket cost', 'FDL Art. 13(12)', 'Employer pays repatriation unless the worker joins another employer or caused the termination.');
    else add(earn, 'Return air ticket', f.contractTicket ? num(f.ticket) : 0, f.contractTicket ? 'Given under contract or policy' : 'Not payable by law', f.contractTicket ? 'FDL Art. 65(1), 65(4)' : 'FDL Art. 13(12)', f.contractTicket ? 'A better contract term applies over the legal minimum.' : f.newEmployer ? 'Worker has joined another employer.' : 'Termination is due to the worker.');
    if (f.reason === 'deathWork') add(earn, 'Death compensation (work injury)', Math.min(200000, Math.max(18000, basic * 24)), `24 × ${fmt(basic)}, minimum 18,000, maximum 200,000`, 'FDL Art. 37(3)', 'Paid to the family on top of the gratuity.');
    if (num(f.bonus)) add(earn, 'Other contract dues', num(f.bonus), 'Entered amount (bonus, commission, etc.)', 'FDL Arts. 53, 65(1)', 'Anything owed under the contract or company rules.');

    // 6. Deductions
    for (const [key, label, l, why] of [
      ['loan', 'Loan or advance recovery', 'CR Art. 29(1)(a)', 'Loans still owed.'], ['overpaid', 'Amounts overpaid', 'CR Art. 29(1)(a)', 'Paid above entitlement.'],
      ['pension', 'Pension or insurance contributions', 'CR Art. 29(1)(b)', 'Amounts due under pension and insurance law.'],
      ['fines', 'Disciplinary fines', 'CR Art. 29(1)(c), 29(2)', 'Needs a Ministry-approved penalty list. Generally within 3 months of falling due.'],
      ['court', 'Court judgment debt', 'CR Art. 29(1)(d)', 'Needs a court judgment.'], ['damage', 'Damage or loss caused', 'CR Art. 29(1)(e), 29(2)', 'Employee fault. Generally within 3 months of falling due.'],
    ]) if (num(f[key])) add(cut, label, num(f[key]), 'Entered amount', `FDL Art. 51(7); ${l}`, why);

    const gross = r2(earn.reduce((t, l) => t + l.amount, 0)), deductions = r2(cut.reduce((t, l) => t + l.amount, 0));
    const due = iso(ms(f.end) + (dead ? 10 : 14) * DAY);
    return { earn, cut, gross, deductions, net: r2(gross - deductions), wage, years, full, rest, served, unpaid,
      due, dueLaw: dead ? 'FDL Art. 15(1)' : 'FDL Art. 53', claimBy: iso(plusYears(f.end, 2)), reasonLaw: ARTICLE[f.reason] };
  }

  if (typeof module !== 'undefined') { module.exports = calculate; return; }

  window.WoflEos = ({ h, field, today, staff, slips, leave, advanceDue, code, leaveOn, pick }) => {
    const date = d => new Date(d + 'T00:00').toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
    const emp = staff.find(e => e.employee_code === code) || {};
    const inputs = {}, out = h('div', { className: 'eos-out', ariaLive: 'polite' });
    const add = (key, label, type = 'number', value = '', options) => {
      const [el, i] = field(label, type, options && []);
      if (options) options.forEach(([v, t]) => i.add(new Option(t, v)));
      if (type === 'checkbox') { el.className = 'pick'; el.replaceChildren(i, label); i.checked = !!value; } else i.value = value ?? '';
      i.oninput = () => { if (key === 'reason') defaults(); if (key === 'end') { salary(); balanceAt(); } show(); };
      inputs[key] = i; return el;
    };
    const card = (title, hint, ...body) => h('fieldset', {}, h('legend', {}, title), hint ? h('p', { className: 'eos-hint' }, hint) : '', body);
    const who = h('select', { onchange: () => pick(who.value) }, new Option('Choose employee, or type figures', ''),
      staff.map(e => new Option(`${e.employee_name} (${e.employee_code})${e.active ? '' : ', inactive'}`, e.employee_code)));
    who.value = code || '';
    const salary = () => {
      const d = inputs.end.value; if (!d) return;
      const paid = slips.some(s => s.employee_code === code && s.paid_at && s.period.slice(0, 7) === d.slice(0, 7));
      const last = iso(ms(d) + DAY).slice(8) === '01';
      inputs.salaryDays.value = paid ? 0 : last ? 30 : Math.min(30, +d.slice(8));
    };
    const defaults = () => { const [, by, days, ticket] = REASONS[inputs.reason.value]; inputs.noticeBy.value = by; inputs.noticeDays.value = days; inputs.noticeServed.value = days; inputs.ticketDue.checked = ticket; };
    const balanceAt = () => { const l = inputs.end.value && leaveOn(inputs.end.value); inputs.leaveBalance.value = l ? l.balance.toFixed(2) : ''; };
    const form = h('div', { className: 'eos-form' },
      card('1. Employee and exit', '', h('label', { className: 'wide' }, 'Employee', who),
        add('join', 'Joining date', 'date', emp.join_date), add('end', 'Last working day', 'date', today()),
        add('reason', 'Reason for leaving', '', 'resign', Object.entries(REASONS).map(([k, v]) => [k, v[0]])),
        add('pattern', 'Work pattern', '', 'full', [['full', 'Full time'], ['part', 'Part time / job share'], ['temporary', 'Temporary']]),
        add('partPct', 'Part-time hours as % of full time', 'number', 50), add('unpaidDays', 'Unpaid leave / absence days (whole service)'),
        add('national', 'UAE national (pension scheme)', 'checkbox')),
      card('2. Last monthly salary (AED)', 'Gratuity and leave use basic only. Salary and notice use the full wage.',
        add('basic', 'Basic', 'number', emp.basic), add('housing', 'Housing', 'number', emp.housing), add('transport', 'Transport', 'number', emp.transport), add('other', 'Other allowance', 'number', emp.other)),
      card('3. Salary, leave and notice', 'Leave balance comes from the leave records: 2.5 days a month, less leave paid. Change it if needed; a minus figure means paid in advance.',
        add('salaryDays', 'Salary days not yet paid'), add('leaveBalance', 'Unpaid leave balance (days)'),
        add('noticeBy', 'Notice pay owed by', '', '', [['', 'Nobody'], ['employer', 'Employer'], ['employee', 'Employee']]),
        add('noticeDays', 'Contract notice (days)'), add('noticeServed', 'Notice days served or waived')),
      card('4. Extra work not yet paid', '', add('otDay', 'Overtime hours (day)'), add('otNight', 'Overtime hours (10 pm to 4 am)'), add('restDays', 'Rest days worked'), add('holidays', 'Public holidays worked')),
      card('5. Ticket and other dues', '', add('ticket', 'Air ticket cost'), add('bonus', 'Bonus, commission, other'), add('unlawful', 'Court compensation (Art. 47)'),
        add('ticketDue', 'Termination not caused by the worker', 'checkbox'), add('newEmployer', 'Joined another UAE employer', 'checkbox'), add('contractTicket', 'Contract gives a ticket anyway', 'checkbox')),
      card('6. Deductions', 'Only what the law or a judgment allows.', add('loan', 'Loan or advance', 'number', advanceDue || ''), add('overpaid', 'Overpaid amounts'), add('pension', 'Pension / insurance'),
        add('fines', 'Disciplinary fines'), add('court', 'Court judgment debt'), add('damage', 'Damage or loss')));

    const line = (l, minus) => h('li', { className: l.amount ? '' : 'zero' },
      h('div', { className: 'eos-row' }, h('b', {}, l.label), h('b', {}, (minus && l.amount ? '− ' : '') + fmt(l.amount))),
      h('div', { className: 'eos-how' }, l.how), h('div', { className: 'eos-law' }, h('span', {}, l.law), h('small', {}, l.why)));
    function show() {
      const f = Object.fromEntries(Object.entries(inputs).map(([k, i]) => [k, i.type === 'checkbox' ? i.checked : i.value]));
      f.noticeUnserved = Math.max(0, num(f.noticeDays) - num(f.noticeServed));
      inputs.partPct.parentElement.hidden = f.pattern !== 'part';
      inputs.unlawful.parentElement.hidden = f.reason !== 'terminate';
      let r; try { r = calculate(f); } catch (e) { out.replaceChildren(h('div', { className: 'pr-empty' }, e.message)); return; }
      const name = staff.find(e => e.employee_code === code)?.employee_name || 'Employee';
      const excel = async () => {
        await window.woflLoadXlsx();
        const rows = [['End of service settlement', name, code || ''], ['Joined', f.join, 'Last day', f.end], ['Reason', REASONS[f.reason][0], r.reasonLaw], [],
          ['Item', 'Calculation', 'Law applied', 'Explanation', 'AED'],
          ...r.earn.map(l => [l.label, l.how, l.law, l.why, l.amount]), ...r.cut.map(l => [l.label, l.how, l.law, l.why, -l.amount]), ['NET SETTLEMENT', '', '', '', r.net], ['Pay by', r.due, r.dueLaw]];
        const book = XLSX.utils.book_new(), sheet = XLSX.utils.aoa_to_sheet(rows);
        sheet['!cols'] = [34, 52, 30, 70, 14].map(wch => ({ wch }));
        XLSX.utils.book_append_sheet(book, sheet, 'EOS'); XLSX.writeFile(book, `WOFL-EOS-${code || 'employee'}-${f.end}.xlsx`);
      };
      const print = () => { document.body.classList.add('eos-print'); addEventListener('afterprint', () => document.body.classList.remove('eos-print'), { once: true }); window.print(); };
      out.replaceChildren(
        h('div', { className: 'eos-total' }, h('span', {}, r.net < 0 ? `${name} owes the company` : `Net settlement for ${name}`), h('b', {}, 'AED ' + fmt(Math.abs(r.net))),
          h('small', {}, `Dues ${fmt(r.gross)}, deductions ${fmt(r.deductions)}`)),
        h('div', { className: 'eos-meta' }, [['Service counted', `${r.full} years ${r.rest} days`, 'FDL Arts. 51(4), 33(2), 67'], ['Pay by', date(r.due), r.dueLaw],
          ['Claim time limit', date(r.claimBy), 'FDL Art. 54(9), as amended'], ['Exit ground', REASONS[f.reason][0], r.reasonLaw]]
          .map(([k, v, l]) => h('div', {}, h('span', {}, k), h('b', {}, v), h('small', {}, l)))),
        f.leaveBalance === '' && r.years >= 0.5 ? h('p', { className: 'eos-warn', role: 'alert' }, 'Leave balance is blank, so the whole service is paid as unused leave. Enter the unpaid balance.') : '',
        h('h3', {}, 'Dues'), h('ul', {}, r.earn.map(l => line(l))),
        r.cut.length ? h('div', {}, h('h3', {}, 'Deductions'), h('ul', {}, r.cut.map(l => line(l, true)))) : '',
        h('div', { className: 'eos-notes' }, h('b', {}, 'Also due at exit'),
          h('p', {}, 'Free experience certificate (FDL Art. 13(11)). Employer accommodation may be kept up to 30 days (FDL Art. 16(10)).'),
          h('p', {}, 'FDL = Federal Decree-Law 33/2021 as amended. CR = Cabinet Resolution 1/2022. Arabic text prevails. A contract or policy that is more generous applies (FDL Art. 65). Not for DIFC, ADGM, domestic workers or government staff, or staff in the alternative savings scheme (FDL Art. 51(8)).')),
        h('div', { className: 'pr-toolbar noprint' }, h('button', { type: 'button', className: 'main', onclick: excel }, 'Download Excel'), h('button', { type: 'button', onclick: print }, 'Print / Save as PDF')));
    }
    inputs.leaveBalance.removeAttribute('min'); defaults(); salary(); balanceAt(); show();
    return h('div', { className: 'eos' }, form, out);
  };
})();
