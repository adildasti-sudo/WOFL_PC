/* Admin -> Payslips: a month register, quick entry, PDF and sending to a user. */
(function () {
  'use strict';
  const sb = window.woflClient, host = document.getElementById('admView-payslips'), P = window.WoflPayslip, U = window.woflUI;
  if (!sb || !host || !P) return;
  const { el } = U, { money } = P;
  const EARN = ['Basic salary', 'Housing allowance', 'Transport allowance', 'Overtime', 'Bonus', 'Tips'];
  const CUT = ['Salary advance', 'Penalty', 'Other deduction'];
  let all = [], users = [], current = null;

  const now = new Date(), thisMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  host.insertAdjacentHTML('beforeend', `
    <div class="adm-card" data-payroll-access>
      <h2>Payroll access</h2>
      <p class="sub">Payroll data is separate from general Petty Cash administration. Super admins keep full access; grant payroll access only to the people who prepare or review salaries.</p>
      <div class="adm-table-wrap"><table class="adm-table"><thead><tr><th>Account</th><th>Access</th><th>Active</th><th></th></tr></thead><tbody data-access-rows><tr><td colspan="4">Loading payroll access…</td></tr></tbody></table></div>
      <p class="adm-log" role="status" data-access-status></p>
    </div>
    <div class="adm-card ps-register">
      <div class="ps-head"><label class="adm-f"><span>Month</span><input type="month" data-month value="${thisMonth}"></label>
        <button type="button" class="btn btn-primary" data-act="new">New payslip</button></div>
      <p class="ps-sum" data-sum></p>
      <div class="ps-bulk"><button type="button" class="btn btn-secondary btn-small" data-act="copy">Copy last month</button>
        <button type="button" class="btn btn-secondary btn-small" data-act="sendall">Send all drafts</button></div>
      <p class="adm-log" role="status" data-status></p>
      <ul class="ps-list" data-list></ul>
    </div>
    <form class="adm-card ps-form" data-form hidden novalidate>
      <h2 data-title></h2>
      <datalist id="psPeople"></datalist><datalist id="psEarn">${EARN.map((v) => `<option value="${v}">`).join('')}</datalist><datalist id="psCut">${CUT.map((v) => `<option value="${v}">`).join('')}</datalist>
      <div class="ps-grid">
        <label class="adm-f ps-wide"><span>Employee name</span><input name="employee_name" list="psPeople" autocomplete="off" required></label>
        <label class="adm-f"><span>Employee ID</span><input name="employee_code" autocapitalize="characters" required></label>
        <label class="adm-f"><span>Designation</span><input name="designation"></label>
        <label class="adm-f"><span>Pay date</span><input name="pay_date" type="date" required></label>
        <label class="adm-f"><span>LOP days (unpaid)</span><input name="lop_days" type="number" inputmode="decimal" min="0" step="0.5"></label>
      </div>
      <fieldset><legend>Earnings</legend><div data-lines="earnings"></div><button type="button" class="linkbtn" data-add="earnings">Add earning</button></fieldset>
      <fieldset><legend>Deductions</legend><div data-lines="deductions"></div><button type="button" class="linkbtn" data-add="deductions">Add deduction</button></fieldset>
      <label class="adm-f ps-wide"><span>Send to app user</span><select name="recipient"></select></label>
      <label class="adm-f ps-wide"><span>Note on payslip (optional)</span><input name="note" maxlength="90"></label>
      <div class="ps-net" aria-live="polite"><span data-break></span><strong data-net></strong></div>
      <p class="adm-msg bad" role="alert" data-error></p>
      <div class="ps-actions">
        <button type="submit" class="btn btn-primary" data-mode="send">Save and send</button>
        <button type="submit" class="btn btn-secondary" data-mode="draft">Save as draft</button>
        <button type="button" class="btn btn-secondary" data-act="pdf">Download PDF</button>
        <button type="button" class="btn btn-secondary" data-act="share">Share</button>
      </div>
      <div class="ps-actions"><button type="button" class="linkbtn" data-act="close">Close</button><button type="button" class="linkbtn" data-act="delete">Delete payslip</button></div>
    </form>`);
  const q = (s) => host.querySelector(s), form = q('[data-form]'), F = (n) => form.elements[n];
  const say = (t) => { q('[data-status]').textContent = t; };
  const accessRows = q('[data-access-rows]'), accessSay = (t) => { q('[data-access-status]').textContent = t; };
  const period = () => `${q('[data-month]').value || thisMonth}-01`;
  const inMonth = () => all.filter((s) => s.period === period());
  // The most recent payslip of each employee: the source for suggestions and copying.
  const latest = (list) => [...new Map(list.filter((s) => s.run !== 'Separate').sort((a, b) => a.period.localeCompare(b.period)).map((s) => [s.employee_code, s])).values()];

  function line(kind, label = '', amount = '', schedule = '') {
    const row = el('div', null, q(`[data-lines="${kind}"]`), 'ps-line');
    if (schedule) row.dataset.schedule = schedule;
    const name = Object.assign(el('input', null, row), { value: label, placeholder: 'Description' });
    name.setAttribute('list', kind === 'earnings' ? 'psEarn' : 'psCut'); name.setAttribute('aria-label', 'Description');
    const sum = Object.assign(el('input', null, row), { type: 'number', inputMode: 'decimal', min: '0', step: '0.01', value: amount, placeholder: '0.00' });
    sum.setAttribute('aria-label', 'Amount in AED');
    const x = Object.assign(el('button', '×', row), { type: 'button' });
    x.setAttribute('aria-label', 'Remove line'); x.onclick = () => { row.remove(); preview(); };
    return name;
  }
  // a loan or deduction line keeps its link, so the balance stays right after editing here
  const read = (kind) => [...q(`[data-lines="${kind}"]`).children].map((r) => ({ label: r.children[0].value.trim(), amount: +r.children[1].value || 0, ...(r.dataset.schedule ? { schedule_id: r.dataset.schedule } : {}) })).filter((l) => l.amount);
  const values = () => ({
    employee_name: F('employee_name').value.trim(), employee_code: F('employee_code').value.trim().toUpperCase(), designation: F('designation').value.trim(),
    period: current.period || period(), pay_date: F('pay_date').value, lop_days: +F('lop_days').value || 0,
    earnings: read('earnings'), deductions: read('deductions'), note: F('note').value.trim(), recipient: F('recipient').value || null
  });
  function preview() {
    if (!current) return;
    const t = P.totals(values());
    q('[data-break]').textContent = `Gross ${money(t.gross)}, less ${money(t.cut)}${t.lop ? ` (LOP ${money(t.lop)})` : ''}`;
    q('[data-net]').textContent = `AED ${money(t.net)}`;
  }
  function fill(s) {
    ['employee_name', 'employee_code', 'designation', 'pay_date', 'note'].forEach((n) => { F(n).value = s[n] || ''; });
    F('lop_days').value = +s.lop_days || '';
    F('recipient').value = s.recipient || '';
    ['earnings', 'deductions'].forEach((k) => { q(`[data-lines="${k}"]`).textContent = ''; (s[k] || []).forEach((l) => line(k, l.label, l.amount, l.schedule_id)); });
    if (!(s.earnings || []).length) line('earnings', 'Basic salary');
  }
  function open(s) {
    current = s || { period: period() };
    form.hidden = false; q('[data-error]').textContent = '';
    q('[data-title]').textContent = `${current.id ? 'Edit payslip' : 'New payslip'}, ${P.month(current.period)}`;
    q('[data-act="delete"]').hidden = !current.id;
    fill(current.id ? current : { pay_date: `${current.period.slice(0, 8)}27` });
    preview(); form.scrollIntoView({ block: 'start', behavior: 'smooth' });
    F('employee_name').focus({ preventScroll: true });
  }
  const close = () => { current = null; form.hidden = true; };

  function draw() {
    const list = inMonth().sort((a, b) => a.employee_name.localeCompare(b.employee_name)), drafts = list.filter((s) => !s.published_at).length;
    q('[data-sum]').textContent = `${list.length} payslips, AED ${money(list.reduce((n, s) => n + +s.net, 0))} net, ${drafts} draft`;
    q('[data-act="sendall"]').disabled = !list.some((s) => !s.published_at && s.recipient);
    const ul = q('[data-list]'); ul.textContent = '';
    if (!list.length) el('li', 'No payslips for this month. Copy last month or start a new one.', ul, 'adm-empty');
    list.forEach((s) => {
      const li = el('li', null, ul), main = Object.assign(el('button', null, li, 'ps-row'), { type: 'button', onclick: () => open(s) });
      const who = el('span', null, main); el('strong', s.employee_name, who); el('small', `${s.employee_code}${s.designation ? `, ${s.designation}` : ''}${s.run === 'Separate' ? ', separate run' : ''}`, who);
      const sum = el('span', null, main); el('strong', `AED ${money(s.net)}`, sum); el('em', s.published_at ? 'Sent' : 'Draft', sum, `adm-tag ${s.published_at ? 'is-good' : 'is-warn'}`);
      const pdf = Object.assign(el('button', 'PDF', li, 'btn btn-small btn-secondary'), { type: 'button', onclick: () => P.download(s) });
      pdf.setAttribute('aria-label', `Download payslip of ${s.employee_name}`);
    });
  }
  async function load() {
    const [a, b] = await Promise.all([
      sb.from('payslips').select('*').order('period', { ascending: false }).limit(1000),
      sb.from('profiles').select('user_id,email').eq('approved', true).order('email')]);
    if (a.error || b.error) return say('Payslips are unavailable. Check your connection and that supabase/phase10.sql has been run.');
    all = a.data; users = b.data;
    const chosen = F('recipient').value;
    F('recipient').textContent = '';
    F('recipient').add(new Option('Nobody (PDF only)', ''));
    users.forEach((u) => F('recipient').add(new Option(u.email, u.user_id)));
    F('recipient').value = chosen;
    const people = q('#psPeople'); people.textContent = '';
    latest(all).forEach((s) => people.append(new Option(s.employee_code, s.employee_name)));
    draw();
    await loadAccess();
  }

  async function loadAccess() {
    const [p, a] = await Promise.all([
      sb.from('profiles').select('user_id,email,is_admin,approved').eq('approved', true).order('email'),
      sb.from('payroll_access').select('user_id,access,active')
    ]);
    if (p.error || a.error) {
      accessRows.innerHTML = '<tr><td colspan="4">Run supabase/phase32.sql to enable payroll-specific access.</td></tr>';
      return;
    }
    const assigned = new Map((a.data || []).map((x) => [x.user_id, x]));
    accessRows.textContent = '';
    (p.data || []).filter((u) => !u.is_admin).forEach((u) => {
      const current = assigned.get(u.user_id) || { access: 'viewer', active: false };
      const tr = document.createElement('tr');
      const who = document.createElement('td'); who.textContent = u.email || u.user_id; tr.append(who);
      const level = document.createElement('select'); level.className = 'adm-select'; level.innerHTML = '<option value="viewer">Viewer</option><option value="manager">Manager</option>'; level.value = current.access;
      const levelCell = document.createElement('td'); levelCell.append(level); tr.append(levelCell);
      const active = document.createElement('input'); active.type = 'checkbox'; active.checked = !!current.active;
      const activeCell = document.createElement('td'); activeCell.append(active); tr.append(activeCell);
      const save = document.createElement('button'); save.type = 'button'; save.className = 'btn btn-small btn-primary'; save.textContent = 'Save';
      save.onclick = async () => {
        save.disabled = true;
        const result = active.checked
          ? await sb.from('payroll_access').upsert({ user_id: u.user_id, access: level.value, active: true })
          : await sb.from('payroll_access').update({ active: false }).eq('user_id', u.user_id);
        save.disabled = false;
        accessSay(result.error ? result.error.message : `${u.email || 'User'} payroll access updated.`);
      };
      const actionCell = document.createElement('td'); actionCell.append(save); tr.append(actionCell); accessRows.append(tr);
    });
    if (!accessRows.children.length) accessRows.innerHTML = '<tr><td colspan="4">All approved accounts are super admins.</td></tr>';
  }

  // Choosing a known employee fills everything from their last payslip.
  F('employee_name').addEventListener('change', () => {
    const last = latest(all).find((s) => s.employee_name.toLowerCase() === F('employee_name').value.trim().toLowerCase());
    if (!last || current.id) return;
    const done = inMonth().find((s) => s.employee_code === last.employee_code && s.run !== 'Separate');
    if (done) return open(done);
    fill({ ...last, deductions: last.deductions.filter((l) => !l.schedule_id), pay_date: F('pay_date').value, lop_days: 0, note: '' }); preview();
  });
  form.addEventListener('input', preview);
  q('[data-month]').addEventListener('change', () => { close(); draw(); say(''); });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const send = !!e.submitter && e.submitter.dataset.mode === 'send', s = values(), fail = (t) => { q('[data-error]').textContent = t; };
    if (!s.employee_name || !s.employee_code || !s.pay_date) return fail('Enter the employee name, ID and pay date.');
    if (!s.earnings.length) return fail('Enter at least one earning amount.');
    if ([...s.earnings, ...s.deductions].some((l) => !l.label || l.amount < 0)) return fail('Each amount needs a description and cannot be negative.');
    if (P.totals(s).net < 0) return fail('Deductions are more than earnings.');
    if (send && !s.recipient) return fail('Choose the app user to send to, or save as draft.');
    s.published_at = send ? new Date().toISOString() : null;
    e.submitter.disabled = true;
    const { error } = current.id ? await sb.from('payslips').update(s).eq('id', current.id) : await sb.from('payslips').insert(s);
    e.submitter.disabled = false;
    if (error) return fail(error.code === '23505' ? 'This employee ID already has a payslip for this month.' : error.message);
    const wasNew = !current.id;
    if (wasNew && !send) await sb.rpc('pay_apply');
    close(); await load(); say(`${send ? 'Sent' : 'Saved'}: ${s.employee_name}`);
    if (wasNew) open(); // ready for the next person
  });

  host.addEventListener('click', async (e) => {
    const add = e.target.closest('[data-add]');
    if (add) return line(add.dataset.add).focus();
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const act = b.dataset.act;
    if (act === 'new') return open();
    if (act === 'close') return close();
    if (act === 'pdf' || act === 'share') {
      const s = values();
      if (!s.employee_name || !s.employee_code || !s.pay_date) { q('[data-error]').textContent = 'Enter the employee name, ID and pay date first.'; return; }
      return P[act === 'pdf' ? 'download' : 'share'](s);
    }
    let result;
    if (act === 'delete') {
      if (!await window.confirmAdminAction(`Delete the payslip of ${current.employee_name}? It will also leave their app.`)) return;
      result = await sb.from('payslips').delete().eq('id', current.id); close();
    }
    if (act === 'copy') {
      const have = new Set(inMonth().filter((s) => s.run !== 'Separate').map((s) => s.employee_code));
      const rows = latest(all.filter((s) => s.period < period())).filter((s) => !have.has(s.employee_code)).map((s) => ({
        employee_name: s.employee_name, employee_code: s.employee_code, designation: s.designation, recipient: s.recipient,
        earnings: s.earnings.filter((l) => !['Leave salary', 'Air ticket'].includes(l.label)), deductions: s.deductions.filter((l) => !l.schedule_id), lop_days: 0, period: period(), pay_date: `${period().slice(0, 8)}27` }));
      if (!rows.length) return say('There is nobody left to copy from earlier months.');
      if (!await window.confirmAdminAction(`Create ${rows.length} drafts from each person's last payslip? Check one-off amounts such as bonus or advance before sending.`)) return;
      result = await sb.from('payslips').insert(rows);
    }
    if (act === 'sendall') {
      const ids = inMonth().filter((s) => !s.published_at && s.recipient).map((s) => s.id);
      if (!await window.confirmAdminAction(`Send ${ids.length} payslips for ${P.month(period())}?`)) return;
      close();
      result = await sb.from('payslips').update({ published_at: new Date().toISOString() }).in('id', ids);
    }
    // loans and deductions are added to new drafts by the database
    if (act === 'copy' && !result.error) await sb.rpc('pay_apply');
    await load();
    say(result.error ? result.error.message : 'Done.');
  });

  document.querySelectorAll('[data-adm-view="payslips"]').forEach((b) => b.addEventListener('click', load));
})();
