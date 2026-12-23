/* Admin: change approvals and staff reports */
(function () {
  const cfg = window.WOFL_CLOUD, main = document.getElementById('admMain');
  if (!cfg || !cfg.url || !cfg.anonKey || !window.supabase) return;
  const sb = window.supabase.createClient(cfg.url, cfg.anonKey, { auth: { storageKey: 'wofl-petty-cash-auth', detectSessionInUrl: false } });
  const el = (tag, text, parent, cls) => { const e = document.createElement(tag); if (text != null) e.textContent = text; if (cls) e.className = cls; if (parent) parent.appendChild(e); return e; };
  const money = (n) => Number(n || 0).toLocaleString('en', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const card = (title, viewId) => { const c = el('div', null, document.getElementById(viewId), 'adm-card'); el('h2', title, c); return c; };
  const reqs = card('Expense approvals', 'admView-approvals');
  const requestFilter = el('select', null, reqs);
  requestFilter.setAttribute('aria-label', 'Filter change approval history');
  [['pending', 'Pending'], ['needs_changes', 'Sent back'], ['approved', 'Approved'], ['rejected', 'Rejected'], ['all', 'All recent history']].forEach(([value, label]) => {
    const option = el('option', label, requestFilter);
    option.value = value;
  });
  requestFilter.value = 'pending';
  el('p', 'History shows up to 300 most recent requests.', reqs, 'sub');
  const reqList = el('div', 'Loading approval requests…', reqs);
  const claimsCard = card('Reimbursement claims', 'admView-approvals'), claimList = el('div', 'Loading reimbursement claims…', claimsCard, 'adm-log');
  el('p', 'Only record a claim as paid after you have manually paid the staff member. Enter the bank transfer or cash voucher reference; WOFL does not send money.', claimsCard, 'sub');
  // One section of Approvals at a time.
  const view = document.getElementById('admView-approvals');
  reqs.dataset.pane = 'expenses';
  claimsCard.dataset.pane = 'claims';
  document.getElementById('admApprovals').dataset.pane = 'accounts';
  const noAccounts = el('div', null, view, 'adm-card'); noAccounts.id = 'admNoAccounts'; noAccounts.dataset.pane = 'accounts';
  el('p', 'No accounts are waiting for approval.', noAccounts, 'adm-muted');
  const tabs = el('div', null, null, 'filter-row adm-tabs');
  view.querySelector('.adm-view-title').after(tabs);
  const tabButtons = new Map();
  const showPane = (name) => {
    view.querySelectorAll(':scope > [data-pane]').forEach((section) => section.classList.toggle('pane-on', section.dataset.pane === name));
    tabButtons.forEach((button, key) => { button.classList.toggle('chip-active', key === name); button.setAttribute('aria-pressed', key === name); });
  };
  [['expenses', 'Expenses'], ['claims', 'Claims'], ['items', 'Items'], ['categories', 'Categories'], ['accounts', 'Accounts']].forEach(([name, text]) => {
    const button = el('button', text, tabs, 'chip');
    button.type = 'button';
    button.onclick = () => showPane(name);
    tabButtons.set(name, button);
  });
  showPane('expenses');
  document.querySelector('#admPendingAlert [data-adm-view="approvals"]').addEventListener('click', () => showPane('accounts'));
  const shared = card('Publish team and categories', 'admView-people');
  el('p', 'Choose whose team and categories to add, check the lists, then publish to everyone. Nothing changes until you publish.', shared, 'sub');
  const sourceField = el('div', null, shared, 'field');
  el('label', 'Copy from user', sourceField).htmlFor = 'publishSource';
  const sourceSelect = el('select', null, sourceField); sourceSelect.id = 'publishSource';
  el('h3', 'Team', shared);
  const teamList = el('div', 'Loading team…', shared, 'adm-log');
  const addField = el('div', null, shared, 'field');
  el('label', 'Add an app user to the team', addField).htmlFor = 'publishAddUser';
  const addSelect = el('select', null, addField); addSelect.id = 'publishAddUser';
  el('h3', 'Categories', shared);
  const categoryList = el('div', 'Loading categories…', shared, 'adm-log');
  const publishButton = el('button', 'Publish to all users', shared, 'btn btn-primary btn-block');
  publishButton.type = 'button'; publishButton.disabled = true;
  const publishStatus = el('p', '', shared, 'adm-log'); publishStatus.setAttribute('role', 'status');
  const policyCard = card('Spending policies and cash floats', 'admView-people');
  el('p', 'Limits are optional and do not change existing behavior until you set them. Category limits apply per staff account and calendar month. Float limits cap cash received by the linked account.', policyCard, 'sub');
  const receiptRequired = el('input', null, policyCard);
  receiptRequired.type = 'checkbox';
  const receiptLabel = el('label', 'Require a receipt for each new expense', policyCard, 'adm-policy-toggle');
  receiptLabel.prepend(receiptRequired);
  const floatList = el('div', null, policyCard, 'adm-policy-list');
  const categoryLimitList = el('div', null, policyCard, 'adm-policy-list');
  const policyStatus = el('p', '', policyCard, 'adm-log');
  const savePolicies = el('button', 'Save spending policies', policyCard, 'btn btn-primary btn-block');
  let publishedCompany = null;
  const users = card('Users', 'admView-people'), userList = el('div', 'Loading users…', users, 'adm-log');
  const vendorsCard = card('Vendor directory', 'admView-people');
  el('p', 'Register vendors once to prevent duplicate names and TRNs. Expenses must use a registered vendor and include an invoice number.', vendorsCard, 'sub');
  const vendorForm = el('form', null, vendorsCard, 'adm-vendor-form');
  const vendorName = el('input', null, vendorForm); vendorName.required = true; vendorName.maxLength = 160; vendorName.placeholder = 'Vendor name'; vendorName.setAttribute('aria-label', 'Vendor name');
  const vendorTrn = el('input', null, vendorForm); vendorTrn.required = true; vendorTrn.maxLength = 40; vendorTrn.placeholder = 'Vendor TRN'; vendorTrn.setAttribute('aria-label', 'Vendor TRN');
  const extraFields = (form, v = {}) => {
    const box = el('label', null, form); const notVat = el('input', null, box); notVat.type = 'checkbox'; notVat.checked = !!v.not_vat; box.append(' Not VAT registered');
    const [contact_name, phone, address] = [['contact_name', 'Contact person'], ['phone', 'Phone'], ['address', 'Address']].map(([key, text]) => {
      const input = el('input', null, form); input.value = v[key] || ''; input.placeholder = `${text} (optional)`; input.setAttribute('aria-label', text); return input; });
    return { notVat, values: () => ({ not_vat: notVat.checked, contact_name: contact_name.value.trim() || null, phone: phone.value.trim() || null, address: address.value.trim() || null }) };
  };
  const addExtra = extraFields(vendorForm);
  addExtra.notVat.onchange = () => { vendorTrn.disabled = addExtra.notVat.checked; vendorTrn.required = !addExtra.notVat.checked; };
  const addVendorButton = el('button', 'Add vendor', vendorForm, 'btn btn-primary'); addVendorButton.type = 'submit';
  const vendorStatus = el('p', '', vendorsCard, 'adm-log');
  const vendorList = el('div', 'Loading vendors…', vendorsCard, 'adm-log');
  el('h3', 'Vendor requests', vendorsCard);
  el('p', 'Staff proposals stay unavailable for expenses until approved. You can approve as submitted, correct the details before approval, or reject with a reason.', vendorsCard, 'sub');
  const vendorRequestStatus = el('p', '', vendorsCard, 'adm-log');
  const vendorRequestList = el('div', 'Loading vendor requests…', vendorsCard, 'adm-log');
  let vendors = [];
  vendorForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    addVendorButton.disabled = true;
    vendorStatus.textContent = '';
    try {
      const name = vendorName.value.trim(), trn = vendorTrn.value.trim();
      const extra = addExtra.values();
      if (!name || (!trn && !extra.not_vat)) throw new Error('Enter the vendor name, and a TRN or tick Not VAT registered.');
      const { error } = await sb.from('vendors').insert({ name, vendor_trn: extra.not_vat ? null : trn, ...extra });
      if (error) throw error;
      vendorForm.reset(); vendorTrn.disabled = false; vendorTrn.required = true;
      await load();
    } catch (error) {
      vendorStatus.textContent = `Could not add vendor: ${error.message || error}`;
      vendorStatus.classList.add('bad');
    } finally { addVendorButton.disabled = false; }
  });
  const rep = card('Reports', 'admView-reports');
  const periodBox = el('div', null, rep, 'adm-period');
  const periodSelect = el('select', null, periodBox); periodSelect.setAttribute('aria-label', 'Report period');
  ['This month', 'Last month', 'This year', 'Last year', 'All time', 'Custom dates'].forEach((name) => el('option', name, periodSelect));
  const dateInput = (label) => { const wrap = el('label', label, periodBox, 'adm-date'); const input = el('input', null, wrap); input.type = 'date'; wrap.hidden = true; return input; };
  const fromInput = dateInput('From'), toInput = dateInput('To');
  const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const span = (name) => {
    const d = new Date(), y = d.getFullYear(), m = d.getMonth();
    if (name === 'This month') return { from: iso(new Date(y, m, 1)), to: iso(new Date(y, m + 1, 0)) };
    if (name === 'Last month') return { from: iso(new Date(y, m - 1, 1)), to: iso(new Date(y, m, 0)) };
    if (name === 'This year') return { from: `${y}-01-01`, to: `${y}-12-31` };
    if (name === 'Last year') return { from: `${y - 1}-01-01`, to: `${y - 1}-12-31` };
    if (name === 'Custom dates') return { from: fromInput.value, to: toInput.value };
    return { from: '', to: '' };
  };
  const within = (t, r) => (!r.from || t.txn_date >= r.from) && (!r.to || t.txn_date <= r.to);
  const out = el('div', 'Loading reports…', rep, 'adm-log');
  const closeCard = card('Month close', 'admView-reports');
  el('p', 'Closing a month records the company balance and locks transaction dates through that month. Resolve pending approvals and transfer confirmations first; closed periods cannot be reopened here.', closeCard, 'sub');
  const closeMonth = el('input', null, closeCard); closeMonth.type = 'month';
  const closeButton = el('button', 'Close month', closeCard, 'btn btn-primary');
  const closeStatus = el('p', '', closeCard, 'adm-log');
  const closures = el('div', 'Loading month closes…', closeCard, 'adm-log');
  const now = new Date();
  let staff = [], txns = [], names = new Map(), companyTotals = { received: 0, expenses: 0, transferred: 0 };
  // Transfers the recipient confirmed stay inside the company: the receiving account holds that cash.
  let internalTransfers = new Set();
  const topCategoriesCard = card('Top spending categories', 'admView-overview');
  el('p', 'Approved expenses in the selected report period.', topCategoriesCard, 'sub');
  const topCategoriesList = el('div', null, topCategoriesCard, 'adm-overview-list');
  const recentEntriesCard = card('Latest entries', 'admView-overview');
  el('p', 'Most recent approved activity in the selected report period.', recentEntriesCard, 'sub');
  const recentEntriesList = el('div', null, recentEntriesCard, 'adm-overview-list');
  const viewAllRecent = el('button', 'View all entries', recentEntriesCard, 'linkbtn adm-viewall');
  viewAllRecent.type = 'button';
  viewAllRecent.onclick = () => openDrill(listView('All entries', currentEntries()));
  const viewAllCategories = el('button', 'View all categories', topCategoriesCard, 'linkbtn adm-viewall');
  viewAllCategories.type = 'button';
  viewAllCategories.onclick = () => openDrill(categoriesView());

  // ---- Publish team and categories
  const picks = { source: null, off: new Set(), accounts: new Map(), ticks: new Map(), added: [] };
  let pub = { profiles: [], employees: [], settings: [], links: new Map(), company: {}, team: [], categories: [] };
  const say = (text, bad) => { publishStatus.textContent = text; publishStatus.classList.toggle('bad', !!bad); };
  const person = (p) => `${names.get(p.user_id) || p.email} · ${p.email}`;
  const account = (member) => picks.accounts.has(member.uid) ? picks.accounts.get(member.uid) : pub.links.get(member.uid) || suggested(member);
  // A new member whose name matches an approved account is linked to it unless the admin changes it.
  function suggested(member) {
    const taken = new Set([...pub.links.values(), ...picks.accounts.values()]);
    const match = pub.profiles.find((p) => !taken.has(p.user_id) && (names.get(p.user_id) || '').trim().toLowerCase() === member.name.trim().toLowerCase());
    return match ? match.user_id : '';
  }

  async function fetchPublish() {
    const [company, links, settings, employees] = await Promise.all([
      sb.from('company').select('team,categories').eq('id', 1).maybeSingle(),
      sb.from('employee_account_links').select('employee_uid,linked_user_id'),
      sb.from('user_settings').select('user_id,categories'),
      all('employees')
    ]);
    const failed = company.error || links.error || settings.error;
    if (failed) throw failed;
    Object.assign(pub, { company: company.data || {}, settings: settings.data || [], employees: employees.filter((e) => !e.deleted_at),
      links: new Map((links.data || []).map((l) => [l.employee_uid, l.linked_user_id])) });
  }

  async function loadPublish(profiles) {
    try {
      pub.profiles = profiles.filter((p) => p.approved);
      await fetchPublish();
      const session = await sb.auth.getSession();
      const me = session.data && session.data.session && session.data.session.user.id;
      if (picks.source === null) picks.source = pub.profiles.some((p) => p.user_id === me) ? me : '';
      sourceSelect.replaceChildren(new Option('Nobody (edit the published list only)', ''),
        ...pub.profiles.map((p) => new Option(`${person(p)}${p.user_id === me ? ' (you)' : ''}`, p.user_id)));
      sourceSelect.value = picks.source;
      paintPublish();
    } catch (error) {
      teamList.textContent = `Could not load the team: ${error.message || error}`;
      categoryList.textContent = '';
      publishButton.disabled = true;
    }
  }

  function paintPublish() {
    const fromTeam = pub.employees.filter((e) => e.user_id === picks.source).map((e) => ({ uid: e.uid, name: e.name, role: e.role }));
    const fromCategories = (pub.settings.find((x) => x.user_id === picks.source) || {}).categories;
    pub.team = window.woflPublish.team(pub.company.team, fromTeam, picks.added);
    pub.categories = window.woflPublish.categories(pub.company.categories, fromCategories);

    const tick = (parent, text, checked, onchange) => {
      const label = el('label', null, parent, 'adm-check');
      const box = el('input', null, label); box.type = 'checkbox'; box.checked = checked; box.onchange = () => onchange(box.checked);
      label.append(` ${text}`);
    };
    teamList.replaceChildren();
    if (!pub.team.length) el('p', 'No team members yet. Pick another user above, or add an app user below.', teamList);
    pub.team.forEach(({ member, isNew }) => {
      const row = el('div', null, teamList, 'adm-row');
      const auto = account(member) === member.uid; // added for an app account
      tick(row, `${member.name}${member.role ? ` · ${member.role}` : ''}${isNew ? ' (new)' : ''}${auto ? ' (app user, always included)' : ''}`, !picks.off.has(member.uid),
        (on) => { if (on) picks.off.delete(member.uid); else picks.off.add(member.uid); });
      const select = el('select', null, el('div', null, row, 'field'));
      select.setAttribute('aria-label', `App account for ${member.name}`);
      select.add(new Option('No app account linked', ''));
      pub.profiles.forEach((p) => select.add(new Option(person(p), p.user_id)));
      const current = account(member);
      if (current && !pub.profiles.some((p) => p.user_id === current)) select.add(new Option('Previously linked account is unavailable', current));
      select.value = current;
      if (auto) { select.disabled = true; row.querySelector('input').disabled = true; }
      // Giving an automatic member's account to another member merges the two.
      select.onchange = () => {
        const twin = pub.team.find((x) => x.member.uid === select.value && x.member.uid !== member.uid && account(x.member) === select.value);
        if (twin) { picks.off.add(twin.member.uid); picks.accounts.set(twin.member.uid, ''); }
        picks.accounts.set(member.uid, select.value);
        paintPublish();
      };
    });
    const used = new Set(pub.team.map(({ member }) => account(member)));
    addSelect.replaceChildren(new Option('Choose a user…', ''), ...pub.profiles.filter((p) => !used.has(p.user_id)).map((p) => new Option(person(p), p.user_id)));

    categoryList.replaceChildren();
    if (!pub.categories.length) el('p', 'No categories yet. Pick a user who has some.', categoryList);
    pub.categories.forEach((c) => {
      tick(el('div', null, categoryList), `${c.name} (${c.subcategories.length} ${c.subcategories.length === 1 ? 'subcategory' : 'subcategories'})${c.isNew ? ' (new)' : ''}`,
        picks.ticks.has(c.name) ? picks.ticks.get(c.name) : !c.inactive, (on) => picks.ticks.set(c.name, on));
    });
    publishButton.disabled = false;
  }

  sourceSelect.onchange = () => { picks.source = sourceSelect.value; say(''); paintPublish(); };
  addSelect.onchange = () => {
    const profile = pub.profiles.find((p) => p.user_id === addSelect.value);
    if (!profile) return;
    const name = names.get(profile.user_id) || profile.email;
    const existing = pub.team.find(({ member }) => member.name.trim().toLowerCase() === name.trim().toLowerCase());
    const uid = existing ? existing.member.uid : crypto.randomUUID();
    if (!existing) picks.added.push({ uid, name, role: '' });
    picks.accounts.set(uid, profile.user_id);
    picks.off.delete(uid);
    say('');
    paintPublish();
  };

  publishButton.onclick = async () => {
    publishButton.disabled = true;
    say('');
    try {
      // Read again so edits saved elsewhere since this page loaded are not overwritten.
      await fetchPublish();
      paintPublish();
      publishButton.disabled = true;
      const members = pub.team.filter(({ member }) => !picks.off.has(member.uid)).map(({ member }) => member);
      const categories = window.woflPublish.chosenCategories(pub.categories, picks.ticks);
      const active = categories.filter((c) => !c.inactive);
      if (categories.length && !active.length) throw new Error('Keep at least one category ticked.');
      const links = new Map(members.map((m) => [m.uid, account(m)]).filter(([, user]) => user));
      if (new Set(links.values()).size !== links.size) throw new Error('Each app account can be linked to only one team member.');
      const dropped = (pub.company.categories || []).filter((c) => !c.inactive && !active.some((a) => a.name === c.name)).map((c) => c.name);
      if (dropped.length) {
        const { data: inUse, error } = await sb.from('items').select('category').eq('active', true).neq('status', 'rejected').in('category', dropped);
        if (error) throw error;
        if (inUse.length) throw new Error(`Move the items in ${inUse[0].category} before unticking it.`);
      }
      const unlinked = members.length - links.size;
      const question = `Publish ${members.length} team member(s) and ${active.length} categories to all users?${unlinked ? ` ${unlinked} member(s) have no app account, so staff will not see them on their Team screen.` : ''}`;
      if (!await window.confirmAdminAction(question)) return;
      say('Publishing…');
      const patch = { id: 1, team: members, updated_at: new Date().toISOString() };
      if (categories.length) patch.categories = categories;
      const { error } = await sb.from('company').upsert(patch);
      if (error) throw error;
      // Remove old links first: one account cannot be linked twice.
      const stale = [...pub.links].filter(([uid, user]) => links.get(uid) !== user).map(([uid]) => uid);
      if (stale.length) {
        const { error: removeError } = await sb.from('employee_account_links').delete().in('employee_uid', stale);
        if (removeError) throw removeError;
      }
      const changed = [...links].filter(([uid, user]) => pub.links.get(uid) !== user).map(([employee_uid, linked_user_id]) => ({ employee_uid, linked_user_id }));
      if (changed.length) {
        const { error: linkError } = await sb.from('employee_account_links').upsert(changed, { onConflict: 'employee_uid' });
        if (linkError) throw linkError;
      }
      // Puts back any approved account left without a member (needs supabase/all_users_team.sql).
      const { error: syncError } = await sb.rpc('admin_sync_team');
      if (syncError && !/admin_sync_team/.test(syncError.message)) throw syncError;
      picks.off.clear(); picks.accounts.clear(); picks.ticks.clear(); picks.added.length = 0;
      picks.source = ''; // show exactly what is now published
      await load();
      window.dispatchEvent(new Event('wofl-published'));
      say('Published. Staff phones pick this up the next time they sync.');
    } catch (error) {
      say(`Could not publish: ${error.message || error}`, true);
    } finally { publishButton.disabled = false; }
  };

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
    const labels = [...t.tHead.rows[0].cells].map((cell) => cell.textContent);
    cells.forEach((c, i) => {
      const cell = el('td', c, r);
      cell.dataset.label = labels[i] || '';
      if (i) cell.className = 'num';
    });
    return r;
  };
  const describe = (t) => `${t.txn_date} · ${t.type} · ${money(t.amount)} · ${[t.category, t.subcategory, t.employee_name, t.vendor, t.invoice_number, t.vendor_trn && `TRN ${t.vendor_trn}`, t.vat_amount != null && `VAT ${money(t.vat_amount)}`, t.notes].filter(Boolean).join(' / ')} · ${(t.attachments || []).length} receipt(s)`;

  // Waiting-for-you count on the Approvals tab
  async function renderBadge() {
    const counts = await Promise.all([['change_requests', 'status', 'pending'], ['vendor_requests', 'status', 'pending'],
      ['reimbursement_claims', 'status', 'submitted'], ['profiles', 'approval_status', 'pending']]
      .map(async ([name, column, value]) => (await sb.from(name).select('*', { count: 'exact', head: true }).eq(column, value)).count || 0));
    const waiting = await Promise.all(['items', 'uoms', 'item_requests'].map(async (name) => (await sb.from(name).select('*', { count: 'exact', head: true }).eq('status', 'pending')).count || 0));
    const itemCount = waiting.reduce((a, b) => a + b, 0);
    [['expenses', 'Expenses', counts[0]], ['claims', 'Claims', counts[2]], ['items', 'Items', itemCount], ['accounts', 'Accounts', counts[3]]]
      .forEach(([key, text, n]) => { tabButtons.get(key).textContent = n ? `${text} (${n})` : text; });
    const total = counts.reduce((a, b) => a + b, 0) + itemCount;
    document.querySelectorAll('[data-adm-view="approvals"] span:first-of-type').forEach((label) => {
      label.parentElement.querySelector('.adm-badge')?.remove();
      if (total) label.after(el('b', String(total), null, 'adm-badge'));
    });
  }

  // ---- Drill-down: touch a category or an entry on Home to see what is behind it.
  const drill = el('dialog', null, document.body, 'adm-drill');
  drill.setAttribute('aria-labelledby', 'admDrillTitle');
  const trail = [];
  let skipPop = false;
  const currentEntries = () => txns.filter((x) => !x.deleted_at && within(x, span(periodSelect.value)));
  const sortNewest = (items) => [...items].sort((a, b) => b.txn_date.localeCompare(a.txn_date) || String(b.created_at || '').localeCompare(String(a.created_at || '')));
  const sum = (items) => items.reduce((total, x) => total + Number(x.amount), 0);
  // One row per category share of each expense; `full` is the entry it came from.
  const shares = (items) => items.flatMap((x) => window.woflSplit(x).map((s) => ({ ...x, category: s.category, subcategory: s.subcategory, amount: s.amount, vat_amount: s.vat, full: x })));
  const categoryName = (x) => (x.type === 'expense' && window.woflMixed(x) ? 'Mixed' : x.category);
  const label = (x) => x.vendor || categoryName(x) || (x.type === 'received' ? 'Cash received' : x.employee_name ? `Transfer to ${x.employee_name}` : 'Cash transfer');
  const periodText = () => (periodSelect.value === 'All time' ? 'All time' : `${periodSelect.value} (${span(periodSelect.value).from || 'start'} to ${span(periodSelect.value).to || 'today'})`);

  function paintDrill() {
    const view = trail[trail.length - 1];
    drill.replaceChildren();
    const bar = el('div', null, drill, 'adm-drill-bar');
    if (trail.length > 1) {
      const back = el('button', '‹ Back', bar, 'linkbtn');
      back.type = 'button';
      back.onclick = () => { trail.pop(); paintDrill(); };
    }
    el('h2', view.title, bar).id = 'admDrillTitle';
    const close = el('button', 'Close', bar, 'linkbtn');
    close.type = 'button';
    close.onclick = () => drill.close();
    if (view.sub) el('p', view.sub, drill, 'sub');
    view.render(el('div', null, drill));
    drill.scrollTop = 0;
  }
  function openDrill(view) {
    trail.push(view);
    paintDrill();
    if (!drill.open) { drill.showModal(); history.pushState({ admDrill: 1 }, ''); }
  }
  drill.addEventListener('close', () => {
    trail.length = 0;
    if (history.state && history.state.admDrill) { skipPop = true; history.back(); }
  });
  drill.addEventListener('click', (event) => { if (event.target === drill) drill.close(); });
  addEventListener('popstate', () => {
    if (skipPop) { skipPop = false; return; }
    if (!drill.open) return;
    if (trail.length > 1) { trail.pop(); paintDrill(); history.pushState({ admDrill: 1 }, ''); } else drill.close();
  });

  function tile(parent, name, value) {
    const box = el('div', null, parent, 'adm-drill-tile');
    el('span', name, box);
    el('strong', value, box);
  }
  function bar(parent, name, amount, share, onclick) {
    const row = el('button', null, parent, 'adm-spend-row adm-tap');
    row.type = 'button';
    row.onclick = onclick;
    const head = el('div', null, row, 'adm-spend-head');
    el('span', name, head);
    el('strong', `AED ${money(amount)}`, head);
    el('div', null, el('div', null, row, 'adm-spend-track'), 'adm-spend-fill').style.width = `${Math.max(4, share * 100)}%`;
  }
  function entryRows(parent, items) {
    if (!items.length) { el('p', 'Nothing to show for this period.', parent, 'adm-empty'); return; }
    sortNewest(items).slice(0, 200).forEach((entry) => {
      const item = el('button', null, parent, 'adm-activity-item adm-tap');
      item.type = 'button';
      item.onclick = () => openDrill(entryView(entry.full || entry));
      el('span', entry.type === 'expense' ? '−' : entry.type === 'received' ? '+' : '↗', item, 'adm-activity-icon').setAttribute('aria-hidden', 'true');
      const copy = el('div', null, item, 'adm-activity-copy');
      el('strong', label(entry), copy);
      el('span', [names.get(entry.user_id) || 'Staff', entry.txn_date, categoryName(entry) === 'Mixed' ? 'Mixed' : entry.subcategory].filter(Boolean).join(' · '), copy);
      el('strong', `AED ${money(entry.amount)}`, item, `adm-activity-amount is-${entry.type || 'expense'}`);
    });
    if (items.length > 200) el('p', `Showing the newest 200 of ${items.length}. Download the list for all of them.`, parent, 'sub');
  }
  function downloads(parent, title, items) {
    woflExportButtons(parent, () => {
      const rows = sortNewest(items).map((x) => [x.txn_date, names.get(x.user_id) || 'Staff', label(x), x.invoice_number || '', x.type, +(x.amount - (x.vat_amount || 0)).toFixed(2), +(x.vat_amount || 0), +x.amount]);
      const total = (i) => Math.round(rows.reduce((t, r) => t + r[i], 0) * 100) / 100;
      return { title, name: `wofl-${title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`, head: ['Date', 'Person', 'Details', 'Invoice', 'Type', 'Net', 'VAT', 'Gross'], rows, total: ['TOTAL', '', '', '', '', total(5), total(6), total(7)] };
    }, !items.length);
  }
  function listView(title, items) {
    return { title, sub: periodText(), render(body) {
      tile(el('div', null, body, 'adm-drill-tiles'), 'Total', `AED ${money(sum(items))}`);
      entryRows(body, items);
      downloads(body, title, items);
    } };
  }
  function categoryView(category, subcategory) {
    const all = shares(currentEntries().filter((x) => x.type === 'expense'));
    const items = all.filter((x) => (x.category || 'Other') === category && (subcategory === undefined || (x.subcategory || 'General') === subcategory));
    return { title: subcategory === undefined ? category : `${category} · ${subcategory}`, sub: periodText(), render(body) {
      const tiles = el('div', null, body, 'adm-drill-tiles');
      tile(tiles, 'Total', `AED ${money(sum(items))}`);
      tile(tiles, 'Entries', String(items.length));
      tile(tiles, 'Share of expenses', `${sum(all) ? (sum(items) / sum(all) * 100).toFixed(1) : '0.0'}%`);
      const subs = new Map();
      if (subcategory === undefined) items.forEach((x) => subs.set(x.subcategory || 'General', (subs.get(x.subcategory || 'General') || 0) + Number(x.amount)));
      if (subs.size > 1) {
        el('h3', 'By subcategory', body);
        [...subs].sort((a, b) => b[1] - a[1]).forEach(([name, amount]) => bar(body, name, amount, amount / sum(items), () => openDrill(categoryView(category, name))));
        el('h3', 'Entries', body);
      }
      entryRows(body, items);
      downloads(body, `${category}${subcategory === undefined ? '' : ` ${subcategory}`} expenses`, items);
    } };
  }
  function categoriesView() {
    const items = shares(currentEntries().filter((x) => x.type === 'expense'));
    return { title: 'Spending by category', sub: periodText(), render(body) {
      const totals = new Map();
      items.forEach((x) => totals.set(x.category || 'Other', (totals.get(x.category || 'Other') || 0) + Number(x.amount)));
      if (!totals.size) el('p', 'No approved expenses in this period yet.', body, 'adm-empty');
      [...totals].sort((a, b) => b[1] - a[1]).forEach(([name, amount]) => bar(body, name, amount, amount / sum(items), () => openDrill(categoryView(name))));
    } };
  }
  function entryView(x) {
    return { title: label(x), sub: `${x.type || 'expense'} · ${x.txn_date}`, render(body) {
      const rows = [['Amount', `AED ${money(x.amount)}`], ['Type', x.type], ['Date', x.txn_date], ['Person', names.get(x.user_id) || 'Staff'],
        ['Category', window.woflSplit(x).length > 1 ? window.woflSplitText(x) : x.category], ['Subcategory', window.woflSplit(x).length > 1 ? '' : x.subcategory], ['Vendor', x.vendor], ['Vendor TRN', x.vendor_trn], ['Invoice number', x.invoice_number],
        ['VAT', x.vat_amount != null && x.vat_amount !== '' ? `AED ${money(x.vat_amount)}` : ''], ['Employee', x.employee_name], ['Received from', x.source_employee_name || x.source],
        ['Notes', x.notes], ['Recorded by', x.recorded_by], ['Saved', x.created_at && x.created_at.slice(0, 16).replace('T', ' ')]].filter(([, v]) => v);
      const list = el('dl', null, body, 'adm-drill-facts');
      rows.forEach(([name, value]) => { el('dt', name, list); el('dd', String(value), list); });
      const files = x.attachments || [];
      el('h3', 'Receipts', body);
      if (!files.length) el('p', 'No receipt attached.', body, 'adm-empty');
      files.forEach((file, i) => {
        if (!file.path || file.archived) { el('p', `Receipt ${i + 1} has been archived.`, body, 'sub'); return; }
        const button = el('button', `View receipt ${i + 1}`, body, 'btn btn-secondary btn-block');
        button.type = 'button';
        button.onclick = async () => {
          const { data, error } = await sb.storage.from('receipts').createSignedUrl(file.path, 300);
          if (error) { button.textContent = `Could not open receipt: ${error.message}`; return; }
          location.href = data.signedUrl;
        };
      });
    } };
  }

  function renderOverview() {
    renderBadge();
    const balance = companyTotals.received - companyTotals.expenses - companyTotals.transferred;
    const card = document.getElementById('admOverviewBalance');
    document.getElementById('admBalanceValue').textContent = `AED ${money(balance)}`;
    document.getElementById('admBalanceReceived').textContent = `AED ${money(companyTotals.received)}`;
    document.getElementById('admBalanceExpenses').textContent = `AED ${money(companyTotals.expenses)}`;
    document.getElementById('admBalanceTransferred').textContent = `AED ${money(companyTotals.transferred)}`;
    document.getElementById('admBalanceMeta').textContent = 'Across active entries from all approved users';
    card.classList.toggle('is-negative', balance < 0);
    card.classList.toggle('is-positive', balance >= 0);

    const periodEntries = txns.filter((entry) => !entry.deleted_at && within(entry, span(periodSelect.value)));
    const categories = new Map();
    shares(periodEntries.filter((entry) => entry.type === 'expense')).forEach((entry) => {
      const category = entry.category || 'Other';
      categories.set(category, (categories.get(category) || 0) + Number(entry.amount));
    });
    topCategoriesList.replaceChildren();
    const topCategories = [...categories].sort((a, b) => b[1] - a[1]).slice(0, 4);
    if (!topCategories.length) {
      el('p', 'No approved expenses in this period yet.', topCategoriesList, 'adm-empty');
    } else {
      const highest = topCategories[0][1];
      topCategories.forEach(([category, amount]) => {
        const item = el('button', null, topCategoriesList, 'adm-spend-row adm-tap');
        item.type = 'button';
        item.setAttribute('aria-label', `${category}, AED ${money(amount)}. Show entries`);
        item.onclick = () => openDrill(categoryView(category));
        const head = el('div', null, item, 'adm-spend-head');
        el('span', category, head);
        el('strong', `AED ${money(amount)}`, head);
        const track = el('div', null, item, 'adm-spend-track');
        const fill = el('div', null, track, 'adm-spend-fill');
        fill.style.width = `${Math.max(4, amount / highest * 100)}%`;
        fill.setAttribute('aria-hidden', 'true');
      });
    }

    viewAllCategories.hidden = !topCategories.length;
    viewAllRecent.hidden = !periodEntries.length;
    recentEntriesList.replaceChildren();
    const recentEntries = periodEntries
      .sort((a, b) => b.txn_date.localeCompare(a.txn_date)
        || String(b.created_at || '').localeCompare(String(a.created_at || '')))
      .slice(0, 5);
    if (!recentEntries.length) {
      el('p', 'No approved entries in this period yet.', recentEntriesList, 'adm-empty');
    } else {
      recentEntries.forEach((entry) => {
        const type = entry.type || 'expense';
        const item = el('button', null, recentEntriesList, 'adm-activity-item adm-tap');
        item.type = 'button';
        item.onclick = () => openDrill(entryView(entry));
        const icon = el('span', type === 'expense' ? '−' : type === 'received' ? '+' : '↗', item, 'adm-activity-icon');
        icon.setAttribute('aria-hidden', 'true');
        const copy = el('div', null, item, 'adm-activity-copy');
        el('strong', entry.vendor || categoryName(entry) || (type === 'received' ? 'Cash received' : 'Cash transfer'), copy);
        const detail = [names.get(entry.user_id) || 'Staff', entry.txn_date, categoryName(entry) === 'Mixed' ? 'Mixed' : entry.subcategory].filter(Boolean).join(' · ');
        el('span', detail, copy);
        el('strong', `AED ${money(entry.amount)}`, item, `adm-activity-amount is-${type}`);
      });
    }
  }

  async function loadInternalTransfers() {
    const keys = new Set();
    for (let from = 0; ; from += 1000) {
      const { data, error } = await sb.from('cash_transfer_requests').select('sender_user_id,sender_uid')
        .eq('status', 'confirmed').order('id').range(from, from + 999);
      if (error) throw error;
      data.forEach((r) => keys.add(`${r.sender_user_id}|${r.sender_uid}`));
      if (data.length < 1000) return keys;
    }
  }

  async function reportTransactions() {
    const rows = [];
    for (let from = 0; ; from += 1000) {
      let query = sb.from('transactions').select('*').is('deleted_at', null)
        .order('user_id').order('uid').range(from, from + 999);
      const { data, error } = await query;
      if (error) throw error;
      rows.push(...data);
      if (data.length < 1000) return rows;
    }
  }

  async function loadUsers(profiles) {
    const me = (await sb.auth.getSession()).data.session.user.id;
    userList.textContent = '';
    if (!profiles.length) userList.textContent = 'No accounts found.';
    profiles.sort((a, b) => a.approved - b.approved).forEach((p) => {
      const d = el('div', null, userList, 'adm-step2');
      el('strong', names.get(p.user_id) || p.user_id, d);
      const lastSynced = p.last_synced_at ? new Date(p.last_synced_at) : null;
      const syncedToday = lastSynced && lastSynced.toDateString() === new Date().toDateString();
      const syncLabel = syncedToday ? `Synced today · ${lastSynced.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
        : lastSynced ? `Last synced ${lastSynced.toLocaleString()}` : 'Not synced yet';
      const stateLabel = p.approval_status === 'rejected' ? 'Rejected' : !p.approved ? 'Pending approval' : p.is_admin ? 'Admin' : 'Staff';
      el('p', `${p.email} · ${stateLabel}${p.approval_reason ? `: ${p.approval_reason}` : ''}${p.user_id === me ? ' (you)' : ''} · ${syncLabel}`, d);
      if (p.user_id === me) return;
      const act = (label, change) => {
        el('button', label, d, 'btn btn-small btn-secondary').onclick = async (event) => {
          const button = event.currentTarget;
          if (!await window.confirmAdminAction(`${label}: ${p.email}?`)) return;
          button.disabled = true;
          const { data: updated, error: updateError } = await sb.from('profiles').update(change).eq('user_id', p.user_id).select('user_id');
          const error = updateError || (!updated || !updated.length ? { message: 'the database did not allow this change' } : null);
          if (error) {
            button.disabled = false;
            userStatus.textContent = `Could not update ${p.email}: ${error.message}`;
            return;
          }
          await load();
        };
      };
      if (!p.approved) {
        el('button', 'Approve account', d, 'btn btn-small btn-primary').onclick = async (event) => {
          const button = event.currentTarget; button.disabled = true;
          const { error } = await sb.rpc('decide_user_access', { p_user_id: p.user_id, p_status: 'approved', p_reason: null });
          if (error) { button.disabled = false; userStatus.textContent = `Could not approve ${p.email}: ${error.message}`; return; }
          await load();
        };
      }
      else {
        act(p.is_admin ? 'Remove admin' : 'Make admin', { is_admin: !p.is_admin });
        act('Block', { approved: false, approval_status: 'pending', approval_reason: null, is_admin: false });
      }
    });
  }
  const userStatus = el('p', '', users, 'adm-log');

  async function renderVendors(rows) {
    vendors = rows || [];
    vendorList.replaceChildren();
    if (!vendors.length) { vendorList.textContent = 'No vendors registered yet.'; return; }
    vendors.forEach((vendor) => {
      const item = el('div', null, vendorList, 'adm-step2');
      el('strong', vendor.name, item);
      el('p', [vendor.not_vat ? 'Not VAT registered' : vendor.vendor_trn + (/^\d{15}$/.test(String(vendor.vendor_trn).replace(/\s/g, '')) ? '' : ' (not 15 digits: please correct)'), vendor.active ? 'Active' : 'Archived', vendor.contact_name, vendor.phone, vendor.address].filter(Boolean).join(' · '), item, 'sub');
      const editButton = el('button', 'Edit vendor', item, 'btn btn-small btn-secondary');
      editButton.onclick = () => {
        const editor = el('div', null, item, 'adm-vendor-form');
        const name = el('input', null, editor); name.value = vendor.name; name.required = true; name.maxLength = 160; name.setAttribute('aria-label', 'Edit vendor name');
        const trn = el('input', null, editor); trn.value = vendor.vendor_trn || ''; trn.maxLength = 40; trn.setAttribute('aria-label', 'Edit vendor TRN');
        const editExtra = extraFields(editor, vendor);
        const save = el('button', 'Save vendor', editor, 'btn btn-primary'); save.type = 'button';
        const status = el('p', '', editor, 'adm-log');
        save.onclick = async () => {
          save.disabled = true;
          const extra = editExtra.values();
          if (!name.value.trim() || (!trn.value.trim() && !extra.not_vat)) {
            status.textContent = 'Enter the vendor name, and a TRN or tick Not VAT registered.';
            status.classList.add('bad');
            save.disabled = false;
            return;
          }
          const { error } = await sb.from('vendors').update({ name: name.value.trim(), vendor_trn: extra.not_vat ? null : trn.value.trim(), ...extra }).eq('id', vendor.id);
          if (error) {
            status.textContent = `Could not save vendor: ${error.message}`;
            status.classList.add('bad');
            save.disabled = false;
            return;
          }
          await load();
        };
        editButton.disabled = true;
      };
      el('button', vendor.active ? 'Archive vendor' : 'Reactivate vendor', item, 'btn btn-small btn-secondary').onclick = async (event) => {
        const button = event.currentTarget; button.disabled = true;
        const { error } = await sb.from('vendors').update({ active: !vendor.active }).eq('id', vendor.id);
        if (error) {
          button.disabled = false;
          vendorStatus.textContent = `Could not update vendor: ${error.message}`;
          vendorStatus.classList.add('bad');
          return;
        }
        await load();
      };
    });
  }

  async function renderVendorRequests(rows) {
    vendorRequestList.replaceChildren();
    if (!rows.length) {
      vendorRequestList.textContent = 'No vendor requests yet.';
      return;
    }
    rows.forEach((request) => {
      const item = el('div', null, vendorRequestList, 'adm-step2');
      const requester = names.get(request.user_id) || request.user_id;
      el('strong', request.requested_name, item);
      el('p', `${request.requested_trn} · ${request.status} · requested by ${requester}`, item, 'sub');
      if (request.status !== 'pending') {
        const detail = request.status === 'approved'
          ? `${request.decision_action === 'approve_modified' ? 'Approved with changes' : 'Approved'} as ${request.approved_name || request.requested_name} · TRN ${request.approved_trn || request.requested_trn}`
          : `Rejected${request.decision_reason ? `: ${request.decision_reason}` : ''}`;
        el('p', detail, item, 'sub');
        return;
      }

      const actions = el('div', null, item, 'adm-actions');
      const approve = el('button', 'Approve as submitted', actions, 'btn btn-small btn-primary');
      approve.type = 'button';
      const edit = el('button', 'Approve with changes', actions, 'btn btn-small btn-secondary');
      edit.type = 'button';
      const editForm = el('div', null, item, 'adm-vendor-form hidden');
      const nameInput = el('input', null, editForm);
      nameInput.value = request.requested_name;
      nameInput.required = true;
      nameInput.maxLength = 160;
      nameInput.placeholder = 'Approved vendor name';
      nameInput.setAttribute('aria-label', 'Approved vendor name');
      const trnInput = el('input', null, editForm);
      trnInput.value = request.requested_trn;
      trnInput.required = true;
      trnInput.maxLength = 40;
      trnInput.placeholder = 'Approved vendor TRN';
      trnInput.setAttribute('aria-label', 'Approved vendor TRN');
      const saveEdit = el('button', 'Save changes and approve', editForm, 'btn btn-small btn-primary');
      saveEdit.type = 'button';
      const reasonInput = el('textarea', null, item);
      reasonInput.placeholder = 'Required reason if rejecting';
      reasonInput.setAttribute('aria-label', `Rejection reason for ${request.requested_name}`);
      const reject = el('button', 'Reject request', item, 'btn btn-small btn-danger');
      reject.type = 'button';
      const rowStatus = el('p', '', item, 'adm-log');

      async function decide(action, details) {
        const labels = {
          approve: `Approve ${request.requested_name} as submitted?`,
          approve_modified: `Approve ${details.name} with the modified vendor details?`,
          reject: `Reject ${request.requested_name}?`
        };
        if (!await window.confirmAdminAction(labels[action])) return;
        [approve, edit, saveEdit, reject].forEach((button) => { button.disabled = true; });
        rowStatus.textContent = 'Saving decision…';
        try {
          const { error } = await sb.rpc('decide_vendor_request', {
            p_request_id: request.id, p_action: action,
            p_name: details.name || null, p_vendor_trn: details.vendorTrn || null, p_reason: details.reason || null
          });
          if (error) throw error;
          vendorRequestStatus.textContent = 'Vendor request decision saved.';
          await load();
        } catch (error) {
          rowStatus.textContent = `Could not save decision: ${error.message || error}`;
          rowStatus.classList.add('bad');
          [approve, edit, saveEdit, reject].forEach((button) => { button.disabled = false; });
        }
      }

      approve.addEventListener('click', () => decide('approve', {}));
      edit.addEventListener('click', () => editForm.classList.toggle('hidden'));
      saveEdit.addEventListener('click', () => {
        const name = nameInput.value.trim(), vendorTrn = trnInput.value.trim();
        if (!name) {
          rowStatus.textContent = 'Enter the approved vendor name. Leave the TRN empty if not VAT registered.';
          rowStatus.classList.add('bad');
          return;
        }
        decide('approve_modified', { name, vendorTrn });
      });
      reject.addEventListener('click', () => {
        const reason = reasonInput.value.trim();
        if (!reason) {
          rowStatus.textContent = 'Enter a reason before rejecting this vendor request.';
          rowStatus.classList.add('bad');
          reasonInput.focus();
          return;
        }
        decide('reject', { reason });
      });
    });
  }

  const FIELDS = [['amount', 'Amount', true], ['txn_date', 'Date'], ['notes', 'Notes'], ['category', 'Category'], ['subcategory', 'Subcategory'],
    ['vendor_id', 'Vendor'], ['invoice_number', 'Invoice number'], ['vat_amount', 'VAT', true]];
  const lineText = (lines) => (lines || []).map((l) => `${l.name} × ${Number(l.qty)} at ${Number(l.price).toFixed(2)}`).join('; ');
  const fieldText = (row, key, isMoney) => {
    if (isMoney) return money(row[key]);
    if (key === 'vendor_id') return (vendors.find((v) => v.id === row.vendor_id) || {}).name || row.vendor || '';
    return String(row[key] ?? '');
  };
  // Same comparison as the database, so the screen knows when a reason is required.
  const changesBetween = (a, b) => [...FIELDS.map(([key, name, isMoney]) => [name, fieldText(a, key, isMoney), fieldText(b, key, isMoney)]),
    ['Items', lineText(a.line_items), lineText(b.line_items)]].filter(([, x, y]) => x !== y);
  const changeList = (parent, title, rows) => {
    if (!rows.length) return;
    el('h4', title, parent);
    const list = el('dl', null, parent, 'adm-facts');
    rows.forEach(([name, from, to]) => {
      el('dt', name, list);
      const value = el('dd', null, list);
      el('s', from || 'empty', value); value.append(' → '); el('b', to || 'empty', value);
    });
  };
  const receiptButtons = (parent, files) => {
    const bar = el('div', null, parent, 'adm-inline');
    if (!files.length) el('span', 'No receipt attached', bar, 'adm-muted');
    files.forEach((file, i) => {
      if (!file.path || file.archived) { el('span', `Receipt ${i + 1} is archived`, bar, 'adm-muted'); return; }
      const button = el('button', `View receipt ${i + 1}`, bar, 'btn btn-small btn-secondary');
      button.type = 'button';
      button.onclick = async () => {
        const { data, error } = await sb.storage.from('receipts').createSignedUrl(file.path, 300);
        if (error) { button.textContent = `Could not open receipt: ${error.message}`; return; }
        location.href = data.signedUrl;
      };
    });
  };
  const linesTable = (parent, lines) => {
    if (!lines.length) return;
    const t = table(parent, ['Item', 'Qty', 'Price', 'Total']);
    lines.forEach((l) => {
      const r = row(t, [`${l.name}${l.packSize ? ` (${l.packSize} ${l.uom || ''})` : ''}`, String(l.qty), money(l.price), money(l.total ?? l.qty * l.price)]);
      const first = r.cells[0];
      if (l.category) el('span', `${l.category} / ${l.subcategory || ''}`, first, 'adm-line-note');
      if (!l.itemId) el('span', 'New item: not in the list yet', first, 'adm-tag is-warn');
      if (l.priceRise) el('span', `▲ ${l.priceRise}% above last ${money(l.lastPrice)}`, first, 'adm-tag is-bad');
    });
  };

  let requestLoad = 0;
  async function loadRequests() {
    const mine = ++requestLoad;
    const status = requestFilter.value;
    let query = sb.from('change_requests').select('*').order('created_at', { ascending: false }).limit(300);
    if (status !== 'all') query = query.eq('status', status);
    const [{ data, error }, items, units] = await Promise.all([query,
      sb.from('items').select('*').eq('status', 'approved').eq('active', true).order('name'),
      sb.from('uoms').select('id,name').eq('status', 'approved')]);
    if (mine !== requestLoad) return;
    reqList.className = '';
    reqList.removeAttribute('role');
    reqList.textContent = error ? `Could not load approval requests: ${error.message}` : data.length ? '' : `No ${status === 'all' ? '' : `${status.replace('_', ' ')} `}requests.`;
    if (error) return;
    const catalogue = items.data || [], uomName = (id) => ((units.data || []).find((u) => u.id === id) || {}).name || '';
    data.forEach((c) => requestCard(c, catalogue, uomName));
  }

  function requestCard(c, catalogue, uomName) {
    const next = c.new_row, isExpense = next.type === 'expense' && !next.deleted_at;
    const d = el('article', null, reqList, 'adm-request');
    const head = el('header', null, d, 'adm-request-head');
    const who = el('div', null, head);
    el('strong', names.get(c.user_id) || c.user_id, who);
    el('span', `${next.txn_date} · submitted ${new Date(c.created_at).toLocaleDateString()}`, who, 'adm-muted');
    el('strong', `AED ${money(next.amount)}`, head, 'adm-request-amount');
    const tags = el('div', null, d, 'adm-inline');
    el('span', !c.old_row ? 'New expense' : next.deleted_at ? 'Delete' : 'Edit', tags, 'adm-tag');
    const tone = { approved: 'is-good', rejected: 'is-bad', needs_changes: 'is-warn', pending: 'is-warn' }[c.status] || '';
    el('span', { needs_changes: 'Sent back', pending: 'Pending', approved: 'Approved', rejected: 'Rejected', superseded: 'Replaced' }[c.status] || c.status, tags, `adm-tag ${tone}`);
    if (window.woflMixed(next)) el('span', 'Mixed', tags, 'adm-tag');

    const facts = el('dl', null, d, 'adm-facts');
    [['Vendor', next.vendor], ['Invoice', next.invoice_number], ['VAT', next.vat_amount == null ? '' : `AED ${money(next.vat_amount)}`],
      ['Category', window.woflSplit(next).length > 1 ? window.woflSplitText(next) : [next.category, next.subcategory].filter(Boolean).join(' / ')],
      ['Type', next.type === 'expense' ? '' : next.type], ['Employee', next.employee_name], ['Notes', next.notes]]
      .filter(([, v]) => v).forEach(([name, value]) => { el('dt', name, facts); el('dd', value, facts); });
    const linesBox = el('div', null, d);
    linesTable(linesBox, next.line_items || []);
    receiptButtons(d, next.attachments || []);
    if (c.old_row && !next.deleted_at && c.status !== 'approved') changeList(d, 'Change requested by staff', changesBetween(c.old_row, next));
    changeList(d, 'Corrected by admin', (c.corrections || []).map((x) => [x.field, x.from, x.to]));
    if (c.decided_at) el('p', `Decided ${new Date(c.decided_at).toLocaleString()}${c.decision_reason ? ` · ${c.decision_reason}` : ''}`, d, 'adm-muted');

    if (c.status === 'needs_changes') {
      el('p', 'Waiting for the staff member to correct and resubmit. Close it if it is no longer needed, so it stops blocking month close.', d, 'adm-muted');
      const closeError = el('p', '', d, 'adm-msg bad hidden');
      const bar = el('div', null, d, 'adm-inline adm-decide');
      const closeReason = el('input', null, bar);
      closeReason.type = 'text'; closeReason.maxLength = 500; closeReason.placeholder = 'Reason for closing';
      closeReason.setAttribute('aria-label', 'Reason for closing this sent-back request');
      el('button', 'Close request', bar, 'btn btn-small btn-secondary').onclick = async (event) => {
        if (!closeReason.value.trim()) {
          closeError.textContent = 'Enter a reason before closing this request.';
          closeError.classList.remove('hidden');
          closeReason.focus();
          return;
        }
        const button = event.currentTarget;
        button.disabled = true;
        const { error: closeFailure } = await sb.rpc('decide_change_request', { p_request_id: c.id, p_action: 'reject', p_reason: closeReason.value.trim(), p_new_row: null });
        if (closeFailure) {
          button.disabled = false;
          closeError.textContent = `Could not close this request: ${closeFailure.message}`;
          closeError.classList.remove('hidden');
          return;
        }
        await load();
      };
      return;
    }
    if (c.status !== 'pending') return;

    const proposed = { ...next };
    const lines = (next.line_items || []).map((line) => ({ ...line }));
    if (lines.length) proposed.line_items = lines;
    let approveButton, commentLabel;
    // The button and the comment label say when this has become a correction.
    const refresh = () => {
      if (!approveButton || !isExpense) return;
      const changed = changesBetween(next, proposed).length > 0;
      approveButton.textContent = changed ? 'Correct and accept' : 'Accept';
      commentLabel.textContent = changed ? 'Reason for the correction (required)' : 'Comment (required to reject or return)';
    };
    const redrawLines = () => { linesBox.replaceChildren(); linesTable(linesBox, lines); };

    if (isExpense) {
      const editor = el('details', null, d, 'adm-fold');
      el('summary', 'Correct details', editor);
      const content = el('div', null, editor, 'adm-fields');
      const field = (labelText, value, type, key) => {
        const wrap = el('div', null, content, 'field');
        const inputLabel = el('label', labelText, wrap);
        const input = type === 'textarea' ? el('textarea', null, wrap) : el('input', null, wrap);
        inputLabel.htmlFor = `request-${c.id}-${key}`;
        input.id = inputLabel.htmlFor;
        if (type !== 'textarea') input.type = type;
        input.value = value == null ? '' : value;
        if (type === 'number') { input.min = key === 'vat_amount' ? '0' : '0.01'; input.step = '0.01'; }
        input.addEventListener('input', () => {
          proposed[key] = type === 'number' ? (input.value === '' && key === 'vat_amount' ? null : Number(input.value)) : input.value;
          refresh();
        });
        return input;
      };
      const amountInput = field('Amount (AED)', Number(proposed.amount), 'number', 'amount');
      field('Date', proposed.txn_date, 'date', 'txn_date');
      field('Category', proposed.category, 'text', 'category');
      field('Subcategory', proposed.subcategory, 'text', 'subcategory');
      const vendorWrap = el('div', null, content, 'field');
      const vendorLabel = el('label', 'Managed vendor', vendorWrap);
      const vendorSelect = el('select', null, vendorWrap);
      vendorSelect.id = `request-${c.id}-vendor`;
      vendorLabel.htmlFor = vendorSelect.id;
      vendorSelect.add(new Option('Select vendor', ''));
      vendors.forEach((vendor) => {
        if (vendor.active || vendor.id === proposed.vendor_id) vendorSelect.add(new Option(`${vendor.name}${vendor.active ? '' : ' (archived)'}`, vendor.id));
      });
      vendorSelect.value = proposed.vendor_id || '';
      vendorSelect.addEventListener('change', () => {
        const vendor = vendors.find((item) => item.id === vendorSelect.value);
        proposed.vendor_id = vendor ? vendor.id : null;
        proposed.vendor = vendor ? vendor.name : null;
        proposed.vendor_trn = vendor ? vendor.vendor_trn : null;
        trnInput.value = vendor ? vendor.vendor_trn || '' : '';
        refresh();
      });
      field('Invoice number', proposed.invoice_number, 'text', 'invoice_number');
      const trnInput = field('Vendor TRN', proposed.vendor_trn, 'text', 'vendor_trn');
      trnInput.readOnly = true;
      const vatInput = field('VAT amount (AED, optional)', proposed.vat_amount, 'number', 'vat_amount');
      field('Notes', proposed.notes, 'textarea', 'notes').parentElement.classList.add('adm-wide');
      // Item lines can be corrected here; the amount follows lines plus VAT.
      if (lines.length) {
        const retotal = () => {
          const total = lines.reduce((n, l) => n + Math.round(l.qty * l.price * 100) / 100, 0);
          proposed.amount = Math.round((total + Number(proposed.vat_amount || 0)) * 100) / 100;
          amountInput.value = proposed.amount;
          refresh();
        };
        lines.forEach((line, index) => {
          const group = el('fieldset', null, editor, 'adm-line-edit');
          el('legend', line.name, group);
          [['qty', 'Quantity'], ['price', 'Price excl. VAT']].forEach(([key, text]) => {
            const wrap = el('div', null, group, 'field');
            const label = el('label', text, wrap);
            const input = el('input', null, wrap);
            input.id = `request-${c.id}-line-${index}-${key}`;
            label.htmlFor = input.id;
            input.type = 'number'; input.step = 'any'; input.min = '0'; input.value = line[key];
            input.addEventListener('input', () => {
              line[key] = Number(input.value);
              line.total = Math.round(line.qty * line.price * 100) / 100;
              retotal(); redrawLines();
            });
          });
        });
        vatInput.addEventListener('input', retotal);
      }

      // Missing items typed by staff: create each one, or pick an existing item, before accepting.
      lines.forEach((line) => {
        if (line.itemId) return;
        const box = el('div', null, d, 'adm-missing');
        el('h4', `Missing item: ${line.name}`, box);
        el('p', `${line.itemType === 'service' ? 'Service' : 'Goods'} · ${line.packSize} ${uomName(line.uomId)} · AED ${money(line.price)}`, box, 'adm-muted');
        const bar = el('div', null, box, 'adm-inline');
        const pick = el('select', null, bar);
        pick.setAttribute('aria-label', `Existing item for ${line.name}`);
        pick.add(new Option('Use an existing item…', ''));
        catalogue.forEach((i) => pick.add(new Option(`${i.name}, ${Number(i.pack_size)} ${uomName(i.uom_id)}`, i.id)));
        const near = window.woflSimilar(line.name, catalogue);
        if (near.length) el('p', `Similar already in the list: ${near.join(', ')}`, box, 'adm-muted');
        const create = el('div', null, box, 'adm-inline');
        const category = el('select', null, create);
        category.setAttribute('aria-label', `Category for new item ${line.name}`);
        category.add(new Option('Category for the new item…', ''));
        (publishedCompany && publishedCompany.categories || []).filter((x) => !x.inactive).forEach((x) =>
          (x.subcategories || []).forEach((s) => category.add(new Option(`${x.name} / ${s}`, `${x.name}|||${s}`))));
        category.value = line.category ? `${line.category}|||${line.subcategory}` : '';
        const make = el('button', 'Create item', create, 'btn btn-small btn-secondary');
        make.type = 'button';
        const note = el('p', '', box, 'adm-msg bad hidden');
        const original = { ...line };
        const use = (item) => {
          Object.assign(line, { itemId: item.id, name: item.name, uom: uomName(item.uom_id), packSize: Number(item.pack_size), category: item.category, subcategory: item.subcategory });
          delete line.newItem;
          redrawLines(); refresh();
        };
        pick.onchange = () => {
          const item = catalogue.find((i) => i.id === pick.value);
          if (item) return use(item);
          Object.assign(line, original); delete line.itemId; redrawLines(); refresh();
        };
        make.onclick = async () => {
          const [name, subcategory] = category.value.split('|||');
          note.classList.add('hidden');
          if (!subcategory) { note.textContent = 'Choose a category for the new item.'; note.classList.remove('hidden'); return; }
          make.disabled = true;
          const { data: made, error: failure } = await sb.from('items').insert({ name: line.name, item_type: line.itemType || 'goods', uom_id: line.uomId,
            pack_size: line.packSize, price: line.price, category: name, subcategory, status: 'approved' }).select().single();
          if (failure) { make.disabled = false; note.textContent = `Could not create the item: ${failure.message}`; note.classList.remove('hidden'); return; }
          catalogue.push(made);
          pick.add(new Option(made.name, made.id));
          pick.value = made.id;
          use(made);
          make.textContent = 'Item created';
        };
      });
    }

    const reasonError = el('p', '', d, 'adm-msg bad hidden');
    const reasonField = el('div', null, d, 'field adm-comment');
    commentLabel = el('label', 'Comment (required to reject or return)', reasonField);
    const reason = el('textarea', null, reasonField);
    reason.id = `decision-comment-${c.id}`;
    commentLabel.htmlFor = reason.id;
    reason.maxLength = 500;
    reason.rows = 2;
    const bar = el('div', null, d, 'adm-inline adm-decide');
    const fail = (text) => { reasonError.textContent = text; reasonError.classList.remove('hidden'); };
    [['Accept', 'approve', 'btn-primary'], ['Return with comment', 'send_back', 'btn-secondary'], ['Reject', 'reject', 'btn-danger']].forEach(([label, action, cls]) => {
      const button = el('button', label, bar, `btn btn-small ${cls}`);
      if (action === 'approve') approveButton = button;
      button.onclick = async () => {
        const approving = action === 'approve';
        if (!reason.value.trim() && (!approving || (isExpense && changesBetween(next, proposed).length))) {
          reason.focus();
          return fail(approving ? 'Give a reason for the correction.' : 'Enter a comment before rejecting or returning this request.');
        }
        if (approving && next.type === 'expense' && (!proposed.vendor_id || !String(proposed.invoice_number || '').trim())) return fail('Choose a managed vendor and enter its invoice number before accepting.');
        if (approving && isExpense && lines.some((l) => !l.itemId)) return fail('Create each missing item or pick an existing one first.');
        if (approving && (!Number.isFinite(Number(proposed.amount)) || Number(proposed.amount) <= 0)) return fail('Enter an amount greater than zero before accepting.');
        reasonError.classList.add('hidden');
        button.disabled = true;
        const { error: decisionError } = await sb.rpc('decide_change_request', {
          p_request_id: c.id, p_action: action, p_reason: reason.value.trim() || null,
          p_new_row: approving && next.type === 'expense' ? proposed : null
        });
        if (decisionError) {
          button.disabled = false;
          return fail(`Could not ${action === 'send_back' ? 'return' : action} this request: ${decisionError.message}`);
        }
        let receiptWarning = '';
        if (action !== 'send_back') {
          const retained = approving ? (proposed.attachments || []) : ((c.old_row && c.old_row.attachments) || []);
          const replaced = approving ? ((c.old_row && c.old_row.attachments) || []) : (next.attachments || []);
          const keep = new Set(retained.map((attachment) => attachment.id));
          const gone = replaced.filter((attachment) => attachment.path && !keep.has(attachment.id)).map((attachment) => attachment.path);
          if (gone.length) {
            const { error: removeError } = await sb.storage.from('receipts').remove(gone);
            if (removeError) receiptWarning = `The request was decided, but some unused receipt files could not be removed: ${removeError.message}`;
          }
        }
        await load();
        if (receiptWarning) {
          reqList.textContent = receiptWarning;
          reqList.className = 'adm-msg bad';
          reqList.setAttribute('role', 'alert');
        }
      };
    });
    refresh();
  }

  function renderPolicyFields(company) {
    publishedCompany = company || { team: [], categories: [], policies: {} };
    const policies = publishedCompany.policies || {};
    receiptRequired.checked = !!policies.receipt_required;
    floatList.replaceChildren();
    categoryLimitList.replaceChildren();
    (publishedCompany.team || []).forEach((member) => {
      const field = el('div', null, floatList, 'field adm-policy-row');
      const input = el('input', null, field);
      input.type = 'number';
      input.min = '0';
      input.step = '0.01';
      input.placeholder = 'No limit';
      input.dataset.floatUid = member.uid;
      input.setAttribute('aria-label', `${member.name} cash float limit in AED`);
      input.value = policies.float_limits && policies.float_limits[member.uid] != null ? policies.float_limits[member.uid] : '';
      input.id = `float-${member.uid}`;
      const label = el('label', `${member.name} · float limit (AED)`, field);
      label.htmlFor = input.id;
    });
    (publishedCompany.categories || []).filter((c) => !c.inactive).forEach((category, index) => {
      const field = el('div', null, categoryLimitList, 'field adm-policy-row');
      const input = el('input', null, field);
      input.type = 'number';
      input.min = '0';
      input.step = '0.01';
      input.placeholder = 'No limit';
      input.dataset.category = category.name;
      input.setAttribute('aria-label', `${category.name} monthly spending limit in AED`);
      input.value = policies.category_monthly_limits && policies.category_monthly_limits[category.name] != null
        ? policies.category_monthly_limits[category.name] : '';
      input.id = `category-limit-${index}`;
      const label = el('label', `${category.name} · monthly limit (AED)`, field);
      label.htmlFor = input.id;
    });
  }

  savePolicies.addEventListener('click', async () => {
    const floatLimits = {};
    const categoryLimits = {};
    for (const input of floatList.querySelectorAll('input')) {
      if (input.value === '') continue;
      const value = Number(input.value);
      if (!Number.isFinite(value) || value < 0) {
        policyStatus.textContent = 'Float limits must be zero or a positive amount.';
        policyStatus.classList.add('bad');
        input.focus();
        return;
      }
      floatLimits[input.dataset.floatUid] = value;
    }
    for (const input of categoryLimitList.querySelectorAll('input')) {
      if (input.value === '') continue;
      const value = Number(input.value);
      if (!Number.isFinite(value) || value < 0) {
        policyStatus.textContent = 'Category limits must be zero or a positive amount.';
        policyStatus.classList.add('bad');
        input.focus();
        return;
      }
      categoryLimits[input.dataset.category] = value;
    }
    savePolicies.disabled = true;
    policyStatus.textContent = 'Saving policies…';
    policyStatus.classList.remove('bad');
    try {
      const current = publishedCompany || { team: [], categories: null };
      const policies = {
        receipt_required: receiptRequired.checked,
        float_limits: floatLimits,
        category_monthly_limits: categoryLimits
      };
      const { error } = await sb.from('company').upsert({
        id: 1, policies,
        updated_at: new Date().toISOString()
      });
      if (error) throw error;
      publishedCompany = { ...current, policies };
      policyStatus.textContent = 'Policies saved. Staff devices apply them on their next sync.';
    } catch (error) {
      policyStatus.textContent = `Could not save policies: ${error.message || error}`;
      policyStatus.classList.add('bad');
    } finally { savePolicies.disabled = false; }
  });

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
    addReports();
  }

  // Every report: heading row, rows, then a totals row. All download as Excel, PDF or JPEG.
  let chosen = 'Cash statement';
  function addReports() {
    const range = span(periodSelect.value);
    const all = txns.filter((t) => !t.deleted_at).sort((a, b) => `${a.txn_date}${a.created_at || ''}`.localeCompare(`${b.txn_date}${b.created_at || ''}`));
    const list = all.filter((t) => within(t, range));
    const who = (x) => names.get(x.user_id) || 'Staff';
    const what = (x) => `${x.txn_date} · ${who(x)} · ${x.vendor || categoryName(x) || x.employee_name || x.type}`;
    const company = (items) => items.filter((x) => !(x.type === 'received' && x.source === 'transfer')
      && !(x.type === 'transfer' && internalTransfers.has(`${x.user_id}|${x.uid}`)));
    const inOf = (x) => (x.type === 'received' ? +x.amount : 0);
    const outOf = (x) => (x.type === 'received' ? 0 : +x.amount);
    const round = (n) => Math.round(n * 100) / 100;
    const add = (items, value) => round(items.reduce((sum, x) => sum + value(x), 0));
    const spent = list.filter((x) => x.type === 'expense');
    const opening = range.from ? add(company(all.filter((x) => x.txn_date < range.from)), (x) => inOf(x) - outOf(x)) : 0;
    const groups = (items, key) => {
      const map = new Map();
      items.forEach((x) => { const k = key(x); if (!map.has(k)) map.set(k, []); map.get(k).push(x); });
      return [...map];
    };
    // Sum every number column for the totals row.
    const totals = (head, data) => ['TOTAL', ...head.slice(1).map((_, i) => round(data.reduce((sum, r) => sum + r[i + 1], 0)))];
    const simple = (head, data) => [head, data, totals(head, data)];
    const running = (items, key) => {
      let balance = opening;
      const data = groups(company(items), key).map(([name, g]) => {
        const moneyIn = add(g, inOf), moneyOut = add(g, outOf);
        balance = round(balance + moneyIn - moneyOut);
        return [name, moneyIn, moneyOut, round(moneyIn - moneyOut), balance];
      });
      const moneyIn = add(company(items), inOf), moneyOut = add(company(items), outOf);
      return [['Details', 'Money in (Dr)', 'Money out (Cr)', 'Difference', 'Balance'],
        [['Opening balance', '', '', '', opening], ...data], ['TOTAL', moneyIn, moneyOut, round(moneyIn - moneyOut), balance]];
    };
    const compare = (nowName, beforeName) => {
      const a = all.filter((x) => within(x, span(nowName))), b = all.filter((x) => within(x, span(beforeName)));
      const line = (label, pick) => { const x = pick(a), y = pick(b); return [label, x, y, round(x - y), y ? `${((x - y) / Math.abs(y) * 100).toFixed(1)}%` : '—']; };
      const cats = [...new Set(shares([...a, ...b].filter((x) => x.type === 'expense')).map((x) => x.category || 'Other'))];
      return [['Measure', nowName, beforeName, 'Difference', 'Change'], [
        line('Money in', (items) => add(company(items), inOf)),
        line('Money out', (items) => add(company(items), outOf)),
        line('Net (in less out)', (items) => add(company(items), (x) => inOf(x) - outOf(x))),
        ...cats.map((c) => line(`Expense: ${c}`, (items) => add(shares(items.filter((x) => x.type === 'expense')).filter((x) => x.category === c), (x) => +x.amount)))
      ], null];
    };
    let runningExpense = 0;
    const reports = {
      'Cash statement': () => running(list, what),
      'Expenses': () => {
        const head = ['Details', 'Net', 'VAT', 'Gross', 'Running total'];
        const data = spent.map((x) => { runningExpense = round(runningExpense + +x.amount); return [`${what(x)}${x.invoice_number ? ` · Invoice ${x.invoice_number}` : ''}`, round(x.amount - (x.vat_amount || 0)), +(x.vat_amount || 0), +x.amount, runningExpense]; });
        const foot = totals(head, data); foot[4] = runningExpense;
        return [head, data, foot];
      },
      'Month vs last month': () => compare('This month', 'Last month'),
      'Year vs last year': () => compare('This year', 'Last year'),
      'Monthly totals': () => running(list, (x) => x.txn_date.slice(0, 7)),
      'Daily totals': () => running(list, (x) => x.txn_date),
      'Staff summary': () => simple(['Person', 'Money in', 'Money out', 'Difference'],
        groups(list, who).map(([name, g]) => [name, add(g, inOf), add(g, outOf), add(g, (x) => inOf(x) - outOf(x))])),
      'By category': () => simple(['Category', 'AED'], groups(shares(spent), (x) => [x.category || 'Other', x.subcategory].filter(Boolean).join(' / ')).map(([k, g]) => [k, add(g, (x) => +x.amount)])),
      'Vendor and VAT': () => simple(['Vendor', 'Gross', 'VAT'], groups(spent, (x) => [x.vendor || 'No vendor', x.vendor_trn && `TRN ${x.vendor_trn}`].filter(Boolean).join(' · ')).map(([k, g]) => [k, add(g, (x) => +x.amount), add(g, (x) => +(x.vat_amount || 0))])),
      'Transfers': () => simple(['Details', 'AED'], list.filter((x) => x.type === 'transfer').map((x) => [`${x.txn_date} · ${who(x)} to ${x.employee_name || 'employee'}`, +x.amount])),
      'Missing receipts': () => simple(['Details', 'AED'], spent.filter((x) => !(x.attachments || []).length).map((x) => [what(x), +x.amount]))
    };
    const picker = el('div', null, out, 'filter-row');
    const body = el('div', null, out);
    const show = () => {
      [...picker.children].forEach((b) => { b.classList.toggle('chip-active', b.textContent === chosen); b.setAttribute('aria-pressed', b.textContent === chosen); });
      body.replaceChildren();
      runningExpense = 0;
      const [head, data, foot] = reports[chosen]();
      const comparing = chosen.includes(' vs ');
      el('p', comparing ? 'Uses its own dates, not the period above. The current period is still running.' : `${periodSelect.value}: ${range.from || 'start'} to ${range.to || 'today'}`, body, 'sub');
      if (!data.length) el('p', 'Nothing to show for this period.', body, 'adm-empty');
      else {
        const t = table(body, head);
        const show2 = (r) => r.map((v) => (typeof v === 'number' ? money(v) : v));
        data.forEach((r) => row(t, show2(r)));
        if (foot) row(t, show2(foot)).classList.add('adm-total');
        // Tap a person to see their entries and receipts.
        if (chosen === 'Staff summary') {
          const detail = el('div', null, body);
          groups(list, who).forEach(([name, g], i) => {
            const tr = t.tBodies[0].rows[i];
            tr.tabIndex = 0;
            tr.setAttribute('role', 'button');
            tr.setAttribute('aria-label', `View entries for ${name}`);
            tr.onclick = () => showStaff(detail, name, Object.assign([...g], { uid: g[0].user_id }));
            tr.onkeydown = (event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); tr.click(); } };
          });
        }
      }
      el('p', `Download ${chosen}`, body, 'sub');
      woflExportButtons(body, () => ({
        title: `${chosen}${comparing ? '' : ` · ${periodSelect.value}`}`,
        name: `wofl-${chosen.toLowerCase().replace(/ /g, '-')}-${comparing ? 'comparison' : `${range.from || 'start'}-${range.to || 'today'}`}`,
        head, rows: data, total: foot
      }), !data.length);
    };
    Object.keys(reports).forEach((name) => {
      const chip = el('button', name, picker, 'chip');
      chip.type = 'button';
      chip.onclick = () => { chosen = name; show(); };
    });
    show();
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
      el('p', [window.woflSplit(x).length > 1 ? window.woflSplitText(x) : [x.category, x.subcategory].filter(Boolean).join(' / '), x.employee_name, x.vendor && `Vendor: ${x.vendor}`,
        x.invoice_number && `Invoice: ${x.invoice_number}`, x.vat_amount != null && `VAT: AED ${money(x.vat_amount)}`,
        x.vendor_trn && `TRN: ${x.vendor_trn}`, x.notes].filter(Boolean).join(' · ') || 'No details', cell);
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
      const [t, internal, profiles, settings, company, totalsResult, vendorResult, vendorRequestsResult] = await Promise.all([
        reportTransactions(),
        loadInternalTransfers(),
        sb.from('profiles').select('user_id,email,approved,is_admin,last_synced_at,approval_status,approval_reason'),
        sb.from('user_settings').select('user_id,profile'),
        sb.from('company').select('team,categories,policies').eq('id', 1).maybeSingle(),
        sb.rpc('admin_ledger_totals'),
        sb.from('vendors').select('id,name,vendor_trn,active,not_vat,contact_name,phone,address').order('name'),
        sb.from('vendor_requests').select('*').order('created_at', { ascending: false }).limit(100)
      ]);
      if (profiles.error || settings.error || company.error || totalsResult.error || vendorResult.error || vendorRequestsResult.error) throw (profiles.error || settings.error || company.error || totalsResult.error || vendorResult.error || vendorRequestsResult.error);
      txns = t;
      internalTransfers = internal;
      companyTotals = {
        received: Number(totalsResult.data.received || 0),
        expenses: Number(totalsResult.data.expenses || 0),
        transferred: Number(totalsResult.data.transferred || 0)
      };
      renderPolicyFields(company.data);
      names = new Map((profiles.data || []).map((p) => [p.user_id, p.email]));
      (settings.data || []).forEach((s) => { if (s.profile && s.profile.fullName) names.set(s.user_id, s.profile.fullName); });
      await renderVendors(vendorResult.data || []);
      await renderVendorRequests(vendorRequestsResult.data || []);
      render(); await loadUsers(profiles.data || []); await loadRequests(); await loadClaims(); await loadClosures();
      await loadPublish(profiles.data || []);
      staff = await all('employees');
    } catch (e) {
      const message = e.message || e;
      document.getElementById('admBalanceValue').textContent = 'Unavailable';
      document.getElementById('admBalanceMeta').textContent = `Could not load balances: ${message}`;
      topCategoriesList.replaceChildren();
      el('p', `Could not load spending categories: ${message}`, topCategoriesList, 'adm-empty is-error');
      recentEntriesList.replaceChildren();
      el('p', `Could not load recent entries: ${message}`, recentEntriesList, 'adm-empty is-error');
      out.textContent = `Could not load report data: ${message}`;
      userList.textContent = `Could not load users: ${message}`;
      reqList.textContent = `Could not load approvals: ${message}`;
      vendorRequestList.textContent = `Could not load vendor requests: ${message}`;
    }
  }
  periodSelect.onchange = () => { fromInput.parentElement.hidden = toInput.parentElement.hidden = periodSelect.value !== 'Custom dates'; render(); };
  fromInput.onchange = toInput.onchange = () => render();
  requestFilter.addEventListener('change', loadRequests);
  const start = () => { if (!main.classList.contains('hidden')) load(); };
  new MutationObserver(start).observe(main, { attributes: true, attributeFilter: ['class'] });
  start();
})();
