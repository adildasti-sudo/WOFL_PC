/* Admin: change approvals and staff reports */
(function () {
  const cfg = window.WOFL_CLOUD, main = document.getElementById('admMain');
  if (!cfg || !cfg.url || !cfg.anonKey || !window.supabase) return;
  const sb = window.supabase.createClient(cfg.url, cfg.anonKey, { auth: { storageKey: 'wofl-petty-cash-auth', detectSessionInUrl: false } });
  const el = (tag, text, parent, cls) => { const e = document.createElement(tag); if (text != null) e.textContent = text; if (cls) e.className = cls; if (parent) parent.appendChild(e); return e; };
  const money = (n) => Number(n || 0).toLocaleString('en', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const card = (title, viewId) => { const c = el('div', null, document.getElementById(viewId), 'adm-card'); el('h2', title, c); return c; };
  const reqs = card('Changes waiting for approval', 'admView-approvals'), reqList = el('div', 'Loading approval requests…', reqs, 'adm-log');
  const claimsCard = card('Reimbursement claims', 'admView-approvals'), claimList = el('div', 'Loading reimbursement claims…', claimsCard, 'adm-log');
  el('p', 'Only record a claim as paid after you have manually paid the staff member. Enter the bank transfer or cash voucher reference; WOFL does not send money.', claimsCard, 'sub');
  const shared = card('Company team and categories', 'admView-people');
  el('p', 'Set up the team and categories, link each team member to their app account, then publish to all staff. Account links save immediately.', shared, 'sub');
  const linkList = el('div', 'Loading team links…', shared, 'adm-log');
  const linkStatus = el('p', '', shared, 'adm-log');
  let linkAssignments = new Map();
  el('button', 'Publish to all users', shared, 'btn btn-primary btn-block').onclick = async () => {
    const button = shared.querySelector('button');
    button.disabled = true;
    try {
      const session = await sb.auth.getSession();
      const me = session.data && session.data.session && session.data.session.user.id;
      if (!me) throw new Error('Sign in again before publishing the shared team.');
      const [team, mine] = await Promise.all([
        sb.from('employees').select('uid,name,role').eq('user_id', me).is('deleted_at', null),
        sb.from('user_settings').select('categories').eq('user_id', me).maybeSingle()]);
      if (team.error || mine.error) throw (team.error || mine.error);
      const linkedUsers = [...linkAssignments.values()].filter(Boolean);
      if (new Set(linkedUsers).size !== linkedUsers.length) throw new Error('Each app account can be linked to only one team member.');
      if (!await window.confirmAdminAction(`Publish ${team.data.length} team member(s) and your categories to everyone?`)) return;
      const { data: existingLinks, error: linksError } = await sb.from('employee_account_links').select('employee_uid');
      if (linksError) throw linksError;
      const activeEmployees = new Set(team.data.map((member) => member.uid));
      const staleLinks = (existingLinks || []).filter((link) => !activeEmployees.has(link.employee_uid));
      const { error } = await sb.from('company').upsert({ id: 1, team: team.data, categories: mine.data && mine.data.categories, updated_at: new Date().toISOString() });
      if (error) throw error;
      for (const link of staleLinks) {
        const { error: deleteError } = await sb.from('employee_account_links').delete().eq('employee_uid', link.employee_uid);
        if (deleteError) throw deleteError;
      }
      publishStatus.textContent = 'Published. Linked transfers require the recipient to confirm receipt.';
      publishStatus.classList.remove('bad');
    } catch (error) {
      publishStatus.textContent = `Could not publish: ${error.message || error}`;
      publishStatus.classList.add('bad');
    } finally { button.disabled = false; }
  };
  const publishStatus = el('p', '', shared, 'adm-log');
  const users = card('Users', 'admView-people'), userList = el('div', 'Loading users…', users, 'adm-log');
  const rep = card('Staff report', 'admView-reports');
  const month = el('input', null, rep); month.type = 'month';
  el('p', 'Leave the month empty for all time.', rep, 'sub');
  const out = el('div', 'Loading reports…', rep, 'adm-log');
  const closeCard = card('Month close', 'admView-reports');
  el('p', 'Closing a month records the company balance and locks transaction dates through that month. Resolve pending approvals and transfer confirmations first; closed periods cannot be reopened here.', closeCard, 'sub');
  const closeMonth = el('input', null, closeCard); closeMonth.type = 'month';
  const closeButton = el('button', 'Close month', closeCard, 'btn btn-primary');
  const closeStatus = el('p', '', closeCard, 'adm-log');
  const closures = el('div', 'Loading month closes…', closeCard, 'adm-log');
  let staff = [], txns = [], names = new Map();

  async function loadTeamLinks(profiles) {
    try {
      const session = await sb.auth.getSession();
      const me = session.data && session.data.session && session.data.session.user.id;
      if (!me) throw new Error('Sign in again to manage team links.');
      const [team, links] = await Promise.all([
        sb.from('employees').select('uid,name,role').eq('user_id', me).is('deleted_at', null),
        sb.from('employee_account_links').select('employee_uid,linked_user_id')
      ]);
      if (team.error || links.error) throw (team.error || links.error);
      const activeEmployees = new Set(team.data.map((member) => member.uid));
      linkAssignments = new Map((links.data || []).filter((link) => activeEmployees.has(link.employee_uid))
        .map((link) => [link.employee_uid, link.linked_user_id]));
      linkList.textContent = '';
      if (!team.data.length) {
        el('p', 'Add team members on the Team screen before linking app accounts.', linkList);
        return;
      }
      team.data.forEach((member) => {
        const row = el('label', null, linkList, 'adm-step2');
        el('strong', member.name, row);
        const select = el('select', null, row);
        select.setAttribute('aria-label', `App account for ${member.name}`);
        el('option', 'No app account linked', select).value = '';
        profiles.filter((profile) => profile.approved && profile.user_id !== me).forEach((profile) => {
          const option = el('option', `${names.get(profile.user_id) || profile.email} · ${profile.email}`, select);
          option.value = profile.user_id;
        });
        let current = linkAssignments.get(member.uid) || '';
        if (current && !profiles.some((profile) => profile.user_id === current && profile.approved)) {
          const option = el('option', 'Previously linked account is unavailable', select);
          option.value = current;
        }
        select.value = current;
        select.addEventListener('change', () => {
          const duplicate = select.value && [...linkAssignments].some(([uid, userId]) => uid !== member.uid && userId === select.value);
          if (duplicate) {
            select.value = current;
            linkStatus.textContent = 'That app account is already linked to another team member.';
            linkStatus.classList.add('bad');
            return;
          }
          const previous = current;
          const next = select.value;
          select.disabled = true;
          linkStatus.textContent = 'Saving account link…';
          const save = next
            ? sb.from('employee_account_links').upsert({ employee_uid: member.uid, linked_user_id: next }, { onConflict: 'employee_uid' })
            : sb.from('employee_account_links').delete().eq('employee_uid', member.uid);
          save.then(({ error }) => {
            if (error) throw error;
            current = next;
            if (current) linkAssignments.set(member.uid, current);
            else linkAssignments.delete(member.uid);
            linkStatus.textContent = 'Account link saved.';
            linkStatus.classList.remove('bad');
          }).catch((error) => {
            select.value = previous;
            linkStatus.textContent = `Could not save account link: ${error.message || error}`;
            linkStatus.classList.add('bad');
          }).finally(() => { select.disabled = false; });
        });
      });
    } catch (error) {
      linkList.textContent = `Could not load team links: ${error.message || error}`;
    }
  }

  function previousMonthValue() {
    const date = new Date();
    date.setDate(1);
    date.setMonth(date.getMonth() - 1);
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
  }
  closeMonth.value = previousMonthValue();

  async function all(table) {
    const rows = [];
    for (let i = 0; ; i += 1000) {
      const { data, error } = await sb.from(table).select('*').order('user_id').range(i, i + 999).order(table === 'transactions' ? 'uid' : 'user_id');
      if (error) throw error;
      rows.push(...data);
      if (data.length < 1000) return rows;
    }
  }
  const table = (parent, head) => {
    const wrap = el('div', null, parent, 'adm-table-wrap');
    const t = el('table', null, wrap, 'adm-table');
    const r = el('tr', null, el('thead', null, t));
    head.forEach((h, i) => { const cell = el('th', h, r); if (i) cell.className = 'num'; });
    el('tbody', null, t);
    return t;
  };
  const row = (t, cells) => {
    const r = el('tr', null, t.tBodies[0]);
    cells.forEach((c, i) => { const cell = el('td', c, r); if (i) cell.className = 'num'; });
    return r;
  };
  const describe = (t) => `${t.txn_date} · ${t.type} · ${money(t.amount)} · ${[t.category, t.subcategory, t.employee_name, t.notes].filter(Boolean).join(' / ')} · ${(t.attachments || []).length} receipt(s)`;

  function renderOverview() {
    const active = txns.filter((t) => !t.deleted_at);
    const totals = { received: 0, expense: 0, transfer: 0 };
    active.forEach((t) => {
      if (t.type === 'received' && t.source === 'transfer') return;
      if (Object.prototype.hasOwnProperty.call(totals, t.type)) totals[t.type] += Number(t.amount);
    });
    const balance = totals.received - totals.expense - totals.transfer;
    const card = document.getElementById('admOverviewBalance');
    document.getElementById('admBalanceValue').textContent = `AED ${money(balance)}`;
    document.getElementById('admBalanceReceived').textContent = `AED ${money(totals.received)}`;
    document.getElementById('admBalanceExpenses').textContent = `AED ${money(totals.expense)}`;
    document.getElementById('admBalanceTransferred').textContent = `AED ${money(totals.transfer)}`;
    document.getElementById('admBalanceMeta').textContent = active.length
      ? `${active.length} active entr${active.length === 1 ? 'y' : 'ies'} across all approved users`
      : 'No entries recorded yet.';
    card.classList.toggle('is-negative', balance < 0);
    card.classList.toggle('is-positive', balance >= 0);
  }

  async function loadUsers(profiles) {
    const me = (await sb.auth.getSession()).data.session.user.id;
    userList.textContent = '';
    if (!profiles.length) userList.textContent = 'No accounts found.';
    profiles.sort((a, b) => a.approved - b.approved).forEach((p) => {
      const d = el('div', null, userList, 'adm-step2');
      el('strong', names.get(p.user_id) || p.user_id, d);
      el('p', `${p.email} · ${!p.approved ? 'Waiting / blocked' : p.is_admin ? 'Admin' : 'Staff'}${p.user_id === me ? ' (you)' : ''}`, d);
      if (p.user_id === me) return;
      const act = (label, change) => {
        el('button', label, d, 'btn btn-small btn-secondary').onclick = async (event) => {
          if (!await window.confirmAdminAction(`${label}: ${p.email}?`)) return;
          const button = event.currentTarget;
          button.disabled = true;
          const { error } = await sb.from('profiles').update(change).eq('user_id', p.user_id);
          if (error) {
            button.disabled = false;
            userStatus.textContent = `Could not update ${p.email}: ${error.message}`;
            return;
          }
          await load();
        };
      };
      if (!p.approved) act('Approve', { approved: true });
      else {
        act(p.is_admin ? 'Remove admin' : 'Make admin', { is_admin: !p.is_admin });
        act('Block', { approved: false, is_admin: false });
      }
    });
  }
  const userStatus = el('p', '', users, 'adm-log');

  async function loadRequests() {
    const { data, error } = await sb.from('change_requests').select('*').eq('status', 'pending').order('created_at');
    reqList.textContent = error ? `Could not load approval requests: ${error.message}` : data.length ? '' : 'Nothing waiting.';
    (data || []).forEach((c) => {
      const d = el('div', null, reqList, 'adm-step2');
      const requestType = !c.old_row ? 'NEW EXPENSE' : c.new_row.deleted_at ? 'DELETE' : 'EDIT';
      el('strong', `${names.get(c.user_id) || c.user_id}: ${requestType}`, d);
      if (c.old_row) el('p', `Current: ${describe(c.old_row)}`, d);
      el('p', `Requested: ${describe(c.new_row)}`, d);
      const reasonError = el('p', '', d, 'adm-msg bad hidden');
      const reasonField = el('div', null, d, 'field');
      const reasonLabel = el('label', 'Reason if rejecting', reasonField);
      const reason = el('textarea', null, reasonField);
      reason.id = `reject-reason-${c.id}`;
      reasonLabel.htmlFor = reason.id;
      reason.maxLength = 500;
      reason.rows = 2;
      reason.placeholder = 'Required when you reject this request';
      [['Approve', true, 'btn-primary'], ['Reject', false, 'btn-secondary']].forEach(([label, ok, cls]) => {
        el('button', label, d, `btn btn-small ${cls}`).onclick = async (event) => {
          const button = event.currentTarget;
          if (!ok && !reason.value.trim()) {
            reason.focus();
            reasonError.textContent = 'Enter a reason before rejecting this request.';
            reasonError.classList.remove('hidden');
            return;
          }
          reasonError.classList.add('hidden');
          button.disabled = true;
          const { error: e } = await sb.rpc('decide_change', { req: c.id, ok, p_reason: reason.value.trim() || null });
          if (e) {
            button.disabled = false;
            reqList.setAttribute('role', 'alert');
            reqList.textContent = `Could not ${ok ? 'approve' : 'reject'} this change: ${e.message}`;
            return;
          }
          const retained = ok ? (c.new_row.attachments || []) : ((c.old_row && c.old_row.attachments) || []);
          const replaced = ok ? ((c.old_row && c.old_row.attachments) || []) : (c.new_row.attachments || []);
          const keep = new Set(retained.map((a) => a.id));
          const gone = replaced.filter((a) => a.path && !keep.has(a.id)).map((a) => a.path);
          if (gone.length) {
            const { error: removeError } = await sb.storage.from('receipts').remove(gone);
            if (removeError) reqList.textContent = `The request was decided, but some unused receipt files could not be removed: ${removeError.message}`;
          }
          await load();
        };
      });
    });
  }

  async function loadClaims() {
    claimList.textContent = 'Loading reimbursement claims…';
    const claims = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await sb.from('reimbursement_claims').select('*')
        .order('created_at', { ascending: false }).range(from, from + 999);
      if (error) {
        claimList.textContent = `Could not load reimbursement claims: ${error.message}`;
        claimList.classList.add('bad');
        return;
      }
      claims.push(...data);
      if (data.length < 1000) break;
    }
    claimList.replaceChildren();
    if (!claims.length) {
      claimList.textContent = 'No reimbursement claims yet.';
      return;
    }
    claims.forEach((claim) => {
      const item = el('article', null, claimList, 'adm-step2');
      el('strong', `${names.get(claim.claimant_user_id) || claim.claimant_user_id} · AED ${money(claim.amount)}`, item);
      el('p', `${claim.expense_date} · ${claim.category} · ${claim.description}`, item);
      el('p', `Status: ${claim.status}`, item, 'sub');
      if (claim.decision_reason) el('p', `Reason: ${claim.decision_reason}`, item);
      if (claim.payment_reference) el('p', `Payment reference: ${claim.payment_reference}`, item);
      (claim.attachments || []).forEach((attachment, index) => {
        if (attachment.archived) {
          el('p', `Receipt ${index + 1} is in the monthly archive.`, item, 'sub');
          return;
        }
        if (!attachment.path) return;
        const button = el('button', `View receipt ${index + 1}`, item, 'linkbtn');
        button.onclick = async () => {
          button.disabled = true;
          const popup = window.open('about:blank', '_blank');
          if (!popup) {
            button.textContent = 'Allow pop-ups to open this receipt.';
            button.disabled = false;
            return;
          }
          try {
            const { data, error } = await sb.storage.from('receipts').createSignedUrl(attachment.path, 300);
            if (error) throw error;
            popup.opener = null;
            popup.location.href = data.signedUrl;
          } catch (error) {
            popup.close();
            button.textContent = `Could not open receipt: ${error.message || error}`;
          } finally { button.disabled = false; }
        };
      });
      if (claim.status === 'submitted') {
        const reasonField = el('div', null, item, 'field');
        el('label', 'Reason if rejecting', reasonField);
        const reason = el('textarea', null, reasonField);
        reason.maxLength = 500;
        reason.rows = 2;
        reason.placeholder = 'Required when you reject this claim';
        const status = el('p', '', item, 'adm-log');
        [['Approve', true, 'btn-primary'], ['Reject', false, 'btn-secondary']].forEach(([label, approve, cls]) => {
          el('button', label, item, `btn btn-small ${cls}`).onclick = async (event) => {
            const button = event.currentTarget;
            if (!approve && !reason.value.trim()) {
              reason.focus();
              status.textContent = 'Enter a reason before rejecting this claim.';
              status.classList.add('bad');
              return;
            }
            button.disabled = true;
            try {
              const { error } = await sb.rpc('decide_reimbursement_claim', {
                p_claim_id: claim.id, p_approve: approve, p_reason: reason.value.trim() || null
              });
              if (error) throw error;
              await load();
            } catch (error) {
              status.textContent = `Could not ${approve ? 'approve' : 'reject'} this claim: ${error.message || error}`;
              status.classList.add('bad');
              button.disabled = false;
            }
          };
        });
      } else if (claim.status === 'approved') {
        el('p', 'After completing the bank transfer or cash payment, enter its reference below.', item, 'sub');
        const refField = el('div', null, item, 'field');
        el('label', 'Manual payment reference', refField);
        const reference = el('input', null, refField);
        reference.maxLength = 200;
        reference.placeholder = 'Bank transfer ID or cash voucher number';
        const status = el('p', '', item, 'adm-log');
        el('button', 'Record payment', item, 'btn btn-small btn-primary').onclick = async (event) => {
          const button = event.currentTarget;
          if (!reference.value.trim()) {
            status.textContent = 'Enter the payment reference after paying the staff member.';
            status.classList.add('bad');
            reference.focus();
            return;
          }
          button.disabled = true;
          try {
            const { error } = await sb.rpc('record_reimbursement_payment', {
              p_claim_id: claim.id, p_reference: reference.value.trim()
            });
            if (error) throw error;
            await load();
          } catch (error) {
            status.textContent = `Could not record payment: ${error.message || error}`;
            status.classList.add('bad');
            button.disabled = false;
          }
        };
      }
    });
  }

  async function loadClosures() {
    closures.textContent = '';
    const { data, error } = await sb.from('month_closures').select('closed_month,closing_balance,closed_at')
      .order('closed_month', { ascending: false });
    if (error) {
      closures.textContent = `Could not load month closes: ${error.message}`;
      closures.classList.add('bad');
      return;
    }
    if (!data.length) {
      closures.textContent = 'No months have been closed yet.';
      return;
    }
    data.forEach((closure) => {
      const item = el('div', null, closures, 'adm-step2');
      const closedMonth = closure.closed_month.slice(0, 7);
      el('strong', `${closedMonth}: AED ${money(closure.closing_balance)}`, item);
      el('p', `Closed ${new Date(closure.closed_at).toLocaleString()}`, item, 'sub');
    });
  }

  closeButton.onclick = async () => {
    if (!closeMonth.value) {
      closeStatus.textContent = 'Choose a month to close.';
      closeStatus.classList.add('bad');
      return;
    }
    const monthStart = `${closeMonth.value}-01`;
    if (!await window.confirmAdminAction(`Close ${closeMonth.value}? This permanently locks transaction dates through the end of that month.`)) return;
    closeButton.disabled = true;
    closeStatus.textContent = 'Closing month…';
    closeStatus.classList.remove('bad');
    try {
      const { data, error } = await sb.rpc('close_month', { p_month: monthStart });
      if (error) throw error;
      const closure = Array.isArray(data) ? data[0] : data;
      if (!closure) throw new Error('The database did not return the month close result.');
      closeStatus.textContent = `Closed ${closeMonth.value}. Closing balance: AED ${money(closure.closing_balance)}.`;
      await loadClosures();
    } catch (error) {
      closeStatus.textContent = `Could not close the month: ${error.message || error}`;
      closeStatus.classList.add('bad');
    } finally { closeButton.disabled = false; }
  };

  function render() {
    renderOverview();
    out.textContent = '';
    const list = txns.filter((t) => !t.deleted_at && (!month.value || t.txn_date.startsWith(month.value)));
    if (!list.length) el('p', 'No entries for this period.', out, 'adm-log');
    const sum = new Map();
    names.forEach((n, id) => sum.set(id, { received: 0, expense: 0, transfer: 0 }));
    list.forEach((t) => { if (sum.has(t.user_id)) sum.get(t.user_id)[t.type] += Number(t.amount); });
    const t = table(out, ['Person', 'Received', 'Spent', month.value ? 'Net' : 'Balance']);
    const total = { received: 0, expense: 0, transfer: 0 };
    const cells = (name, s) => [name, money(s.received), money(s.expense), money(s.received - s.expense - s.transfer)];
    const detail = el('div', null, out);
    sum.forEach((s, id) => {
      const reportRow = row(t, cells(names.get(id), s));
      const balance = s.received - s.expense - s.transfer;
      reportRow.lastElementChild.classList.add(balance < 0 ? 'balance-negative' : 'balance-positive');
      reportRow.tabIndex = 0;
      reportRow.setAttribute('role', 'button');
      reportRow.setAttribute('aria-label', `View entries for ${names.get(id)}`);
      reportRow.onclick = () => showStaff(detail, names.get(id), Object.assign(list.filter((x) => x.user_id === id), { uid: id }));
      reportRow.onkeydown = (event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); reportRow.click(); } };
    });
    list.forEach((entry) => {
      if (entry.type === 'received' && entry.source === 'transfer') return;
      if (Object.prototype.hasOwnProperty.call(total, entry.type)) total[entry.type] += Number(entry.amount);
    });
    const totalRow = row(t, cells('TOTAL', total));
    totalRow.style.fontWeight = '700';
    totalRow.lastElementChild.classList.add(total.received - total.expense - total.transfer < 0 ? 'balance-negative' : 'balance-positive');
    el('p', 'Balances include money transferred to team members.', out, 'adm-log');
    el('h2', 'Spending by category', out);
    const cats = new Map();
    list.filter((x) => x.type === 'expense').forEach((x) => cats.set(x.category || 'Other', (cats.get(x.category || 'Other') || 0) + Number(x.amount)));
    const ct = table(out, ['Category', 'AED']);
    [...cats].sort((a, b) => b[1] - a[1]).forEach(([k, v]) => row(ct, [k, money(v)]));
  }

  function showStaff(parent, name, list) {
    parent.textContent = '';
    el('h2', `${name}: ${list.length} entries`, parent);
    const team = staff.filter((e) => e.user_id === list.uid && !e.deleted_at).map((e) => e.role ? `${e.name} (${e.role})` : e.name);
    el('p', `Team: ${team.join(', ') || 'none'}`, parent);
    const entries = el('div', null, parent);
    list.sort((a, b) => b.txn_date.localeCompare(a.txn_date)).forEach((x) => {
      const cell = el('div', null, entries, 'adm-step2');
      const heading = el('div', null, cell);
      heading.style.display = 'flex';
      heading.style.justifyContent = 'space-between';
      heading.style.gap = '12px';
      el('strong', `${x.txn_date} · ${x.type}`, heading);
      el('strong', `AED ${money(x.amount)}`, heading);
      el('p', [x.category, x.subcategory, x.employee_name, x.notes].filter(Boolean).join(' · ') || 'No details', cell);
      (x.attachments || []).filter((a) => a.path && !a.archived).forEach((a, i) => {
        const b = el('button', `View receipt ${i + 1}`, cell, 'linkbtn');
        b.onclick = async () => {
          const { data, error } = await sb.storage.from('receipts').createSignedUrl(a.path, 300);
          if (error) {
            b.textContent = `Could not open receipt: ${error.message}`;
            return;
          }
          location.href = data.signedUrl;
        };
      });
    });
    parent.scrollIntoView();
  }

  async function load() {
    try {
      const [t, profiles, settings] = await Promise.all([all('transactions'), sb.from('profiles').select('user_id,email,approved,is_admin'), sb.from('user_settings').select('user_id,profile')]);
      if (profiles.error || settings.error) throw (profiles.error || settings.error);
      txns = t;
      names = new Map((profiles.data || []).map((p) => [p.user_id, p.email]));
      (settings.data || []).forEach((s) => { if (s.profile && s.profile.fullName) names.set(s.user_id, s.profile.fullName); });
      render(); await loadUsers(profiles.data || []); await loadRequests(); await loadClaims(); await loadClosures();
      await loadTeamLinks(profiles.data || []);
      staff = await all('employees');
    } catch (e) {
      const message = e.message || e;
      document.getElementById('admBalanceValue').textContent = 'Unavailable';
      document.getElementById('admBalanceMeta').textContent = `Could not load balances: ${message}`;
      out.textContent = `Could not load report data: ${message}`;
      userList.textContent = `Could not load users: ${message}`;
      reqList.textContent = `Could not load approvals: ${message}`;
    }
  }
  month.onchange = render;
  const start = () => { if (!main.classList.contains('hidden')) load(); };
  new MutationObserver(start).observe(main, { attributes: true, attributeFilter: ['class'] });
  start();
})();
