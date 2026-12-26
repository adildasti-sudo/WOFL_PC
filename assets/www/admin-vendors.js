/* Admin -> Vendors: directory, vendor profiles and staff vendor requests. Cash vendors, so no credit terms or balances. */
(function () {
  const U = window.woflUI, host = document.getElementById('admView-vendors');
  if (!U || !host) return;
  const { el, money, sum, group, newest, iso, button } = U;
  let D = null, history = new Map(), waiting = [];
  const state = { tab: 'directory', q: '', filter: 'Active', period: 'This year', id: null, part: 'invoices', edit: null };
  const root = el('div', null, host, 'adm-page');
  el('p', 'Loading vendors…', root, 'adm-empty');

  const sb = () => window.woflClient;
  const who = (uid) => D.names.get(uid) || 'Staff';
  const cutoff = () => { const d = new Date(); return state.period === 'This month' ? iso(new Date(d.getFullYear(), d.getMonth(), 1)) : state.period === 'This year' ? `${d.getFullYear()}-01-01` : ''; };
  const invoices = (id) => newest(D.txns.filter((t) => t.type === 'expense' && !t.deleted_at && (t.vendor_id === id || D.all.some((v) => v.id === t.vendor_id && v.merged_into === id))));
  const inPeriod = (list) => list.filter((t) => t.txn_date >= cutoff());
  const needs = (v) => [!v.not_vat && !/^\d{15}$/.test(String(v.vendor_trn || '').replace(/\s/g, '')) && 'TRN is not 15 digits', !v.phone && 'No phone number'].filter(Boolean);
  const tag = (parent, text, tone = '') => el('span', text, parent, `adm-tag ${tone}`);

  function paint() {
    if (!D) return;
    const pending = D.vendorRequests.filter((r) => r.status === 'pending');
    U.badge('vendors', pending.length);
    root.replaceChildren();
    const paid = D.txns.filter((t) => t.type === 'expense' && !t.deleted_at && t.vendor_id && t.txn_date >= cutoff());
    const bar = el('div', null, root, 'adm-toolbar');
    U.select(bar, 'Totals for', ['This month', 'This year', 'All time'].map((n) => [n, n]), state.period, (e) => { state.period = e.target.value; paint(); });
    U.tiles(root, [['Active vendors', String(D.vendors.filter((v) => v.active).length)], ['Cash paid', sum(paid, (t) => t.amount)], ['Input VAT', sum(paid, (t) => t.vat_amount)], ['Requests waiting', String(pending.length), pending.length ? 'bad' : '']]);
    U.tabs(root, [['directory', 'Directory'], ['requests', pending.length ? `Requests (${pending.length})` : 'Requests']], state.tab, (key) => { state.tab = key; paint(); });
    if (state.tab === 'requests') requests(); else directory();
  }

  function directory() {
    const tools = el('div', null, root, 'adm-toolbar');
    const search = U.field(tools, 'Search', 'input', { type: 'search', value: state.q, placeholder: 'Name, TRN, contact or phone' });
    search.parentElement.classList.add('adm-grow');
    U.select(tools, 'Show', ['Active', 'Needs details', 'Archived', 'All'].map((n) => [n, n]), state.filter, (e) => { state.filter = e.target.value; drawList(); });
    button(tools, 'Add vendor', () => { state.edit = 'new'; drawDetail(); }, 'btn btn-small btn-primary');
    const view = U.split(root);
    let shown = [];
    const spendOf = (v) => sum(inPeriod(invoices(v.id)), (t) => t.amount);
    function drawList() {
      const q = state.q.toLowerCase();
      shown = D.vendors.filter((v) => (state.filter === 'All' || (state.filter === 'Archived' ? !v.active : v.active && (state.filter === 'Active' || needs(v).length)))
        && `${v.name} ${v.vendor_trn || ''} ${v.contact_name || ''} ${v.phone || ''}`.toLowerCase().includes(q));
      view.list.replaceChildren();
      if (!shown.length) el('p', D.vendors.length ? 'No vendor matches.' : 'No vendors yet. Add your first one.', view.list, 'adm-empty');
      shown.map((v) => [v, spendOf(v)]).sort((a, b) => b[1] - a[1] || a[0].name.localeCompare(b[0].name)).forEach(([v, spend]) => {
        const row = button(view.list, null, () => { state.id = v.id; state.edit = null; state.part = 'invoices'; drawList(); drawDetail(); }, 'adm-item');
        row.toggleAttribute('aria-current', v.id === state.id);
        const copy = el('span', null, row);
        el('strong', v.name, copy);
        el('small', [v.not_vat ? 'Not VAT registered' : `TRN ${v.vendor_trn || 'missing'}`, !v.active && 'Archived'].filter(Boolean).join(' · '), copy);
        el('b', money(spend), row);
      });
    }
    function drawDetail() {
      const box = view.detail, v = D.vendors.find((x) => x.id === state.id);
      box.replaceChildren();
      view.show(!!(v || state.edit));
      if (state.edit) return form(box, state.edit === 'new' ? {} : v);
      if (!v) { el('p', 'Choose a vendor to see invoices, items and history.', box, 'adm-empty'); return; }
      button(box, 'Back to list', () => { state.id = null; drawList(); drawDetail(); }, 'linkbtn adm-back');
      const head = el('header', null, box, 'adm-panel-head'), title = el('div', null, head);
      el('h2', v.name, title);
      const tags = el('div', null, title, 'adm-inline');
      tag(tags, v.active ? 'Active' : 'Archived', v.active ? 'is-good' : '');
      tag(tags, 'Cash vendor');
      needs(v).forEach((n) => tag(tags, n, 'is-warn'));
      const acts = el('div', null, head, 'adm-inline');
      button(acts, 'Edit', () => { state.edit = v.id; drawDetail(); });
      const status = el('p', '', box, 'adm-msg bad');
      button(acts, v.active ? 'Archive' : 'Reactivate', async (e) => {
        e.currentTarget.disabled = true;
        const { error } = await sb().from('vendors').update({ active: !v.active }).eq('id', v.id);
        if (error) { status.textContent = `Could not update vendor: ${error.message}`; return; }
        await window.woflReload();
      });
      const facts = el('dl', null, box, 'adm-facts');
      [['TRN', v.not_vat ? 'Not VAT registered' : v.vendor_trn], ['Contact', v.contact_name], ['Phone', v.phone], ['Address', v.address], ['Added', v.created_at && v.created_at.slice(0, 10)]].forEach(([k, value]) => {
        el('dt', k, facts);
        const dd = el('dd', value ? '' : 'Not recorded', facts);
        if (value && k === 'Phone') el('a', value, dd).href = `tel:${value.replace(/[^+\d]/g, '')}`;
        else if (value) dd.textContent = value;
      });
      const all = invoices(v.id), list = inPeriod(all), total = sum(list, (t) => t.amount);
      U.tiles(box, [['Cash paid', total], ['VAT', sum(list, (t) => t.vat_amount)], ['Invoices', String(list.length)], ['Average invoice', list.length ? total / list.length : 0], ['Last purchase', all[0] ? all[0].txn_date : 'Never']]);
      const now = new Date();
      el('h3', 'Last 6 months', box);
      U.bars(box, [5, 4, 3, 2, 1, 0].map((n) => { const m = iso(new Date(now.getFullYear(), now.getMonth() - n, 1)).slice(0, 7); return [m, sum(all.filter((t) => t.txn_date.startsWith(m)), (t) => t.amount)]; }));
      if (!all.length) el('p', 'No purchases yet.', box, 'adm-muted');
      U.tabs(box, [['invoices', 'Invoices'], ['items', 'Items supplied'], ['pending', 'Waiting approval'], ['history', 'History']], state.part, (key) => { state.part = key; drawDetail(); });
      part(el('div', null, box), v, list);
    }
    function part(box, v, list) {
      if (state.part === 'items') {
        const lines = list.flatMap((t) => (t.line_items || []).map((l) => ({ ...l, date: t.txn_date })));
        const groups = [...group(lines, (l) => l.itemId || l.name).values()];
        U.table(box, { head: ['Item', 'Last price', 'Lowest', 'Highest', 'Purchases', 'Last bought'], counts: [4],
          rows: groups.map((g) => [g[0].name, +g[0].price, Math.min(...g.map((l) => +l.price)), Math.max(...g.map((l) => +l.price)), g.length, g[0].date]),
          onRow: (i) => window.woflOpenItem(groups[i][0].itemId), empty: 'No item lines from this vendor in this period.' });
      } else if (state.part === 'pending') {
        const rows = waiting.filter((c) => c.new_row.vendor_id === v.id);
        U.table(box, { head: ['Date', 'Person', 'Invoice', 'Amount'], rows: rows.map((c) => [c.new_row.txn_date, who(c.user_id), c.new_row.invoice_number || '', +c.new_row.amount]),
          onRow: () => U.go('approvals'), empty: 'Nothing from this vendor is waiting for approval.' });
      } else if (state.part === 'history') {
        const rows = (history.get(v.id) || []).map((h) => {
          const old = h.old_row || {}, next = h.new_row || {};
          const changed = ['name', 'vendor_trn', 'not_vat', 'active', 'contact_name', 'phone', 'address'].filter((k) => old[k] !== next[k]).map((k) => `${k.replace(/_/g, ' ')}: ${old[k] ?? 'empty'} → ${next[k] ?? 'empty'}`);
          return [new Date(h.recorded_at).toLocaleString('en-GB'), h.actor_user_id ? who(h.actor_user_id) : 'System', h.action === 'insert' ? 'Created' : h.action === 'baseline' ? 'Starting record' : changed.join('; ') || 'Saved'];
        });
        U.table(box, { head: ['When', 'By', 'Change'], rows, empty: 'No changes recorded.' });
      } else {
        U.table(box, { head: ['Date', 'Invoice', 'Person', 'Category', 'VAT', 'Amount'], rows: list.map((t) => [t.txn_date, t.invoice_number || '', who(t.user_id), t.category || '', +(t.vat_amount || 0), +t.amount]),
          onRow: (i) => window.woflOpenEntry(list[i]), empty: 'No invoices in this period.' });
        window.woflExportButtons(box, () => ({ title: `${v.name} · invoices · ${state.period}`, name: `wofl-vendor-${v.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
          head: ['Date', 'Invoice', 'Person', 'Category', 'VAT', 'Amount'], rows: list.map((t) => [t.txn_date, t.invoice_number || '', who(t.user_id), t.category || '', +(t.vat_amount || 0), +t.amount]),
          total: ['TOTAL', '', '', '', sum(list, (t) => t.vat_amount), sum(list, (t) => t.amount)] }), !list.length);
      }
    }
    function form(box, v) {
      el('h2', v.id ? `Edit ${v.name}` : 'Add vendor', box);
      const f = el('form', null, box, 'adm-form');
      const name = U.field(f, 'Vendor name', 'input', { value: v.name || '', required: true, maxLength: 160 });
      const trn = U.field(f, 'TRN (15 digits)', 'input', { value: v.vendor_trn || '', maxLength: 40, inputMode: 'numeric' });
      const check = el('label', null, f, 'adm-check'), notVat = el('input', null, check);
      notVat.type = 'checkbox'; notVat.checked = !!v.not_vat; check.append(' Not VAT registered');
      (notVat.onchange = () => { trn.disabled = notVat.checked; })();
      const contact = U.field(f, 'Contact person (optional)', 'input', { value: v.contact_name || '' });
      const phone = U.field(f, 'Phone (optional)', 'input', { value: v.phone || '', type: 'tel' });
      const address = U.field(f, 'Address (optional)', 'input', { value: v.address || '' });
      const status = el('p', '', f, 'adm-msg bad');
      const acts = el('div', null, f, 'adm-inline');
      const save = el('button', v.id ? 'Save vendor' : 'Add vendor', acts, 'btn btn-small btn-primary'); save.type = 'submit';
      button(acts, 'Cancel', () => { state.edit = null; drawDetail(); });
      f.onsubmit = async (event) => {
        event.preventDefault();
        if (!name.value.trim() || (!trn.value.trim() && !notVat.checked)) { status.textContent = 'Enter the vendor name, and a TRN or tick Not VAT registered.'; return; }
        save.disabled = true;
        const row = { name: name.value.trim(), vendor_trn: notVat.checked ? null : trn.value.trim(), not_vat: notVat.checked,
          contact_name: contact.value.trim() || null, phone: phone.value.trim() || null, address: address.value.trim() || null };
        const table = sb().from('vendors');
        const { error } = await (v.id ? table.update(row).eq('id', v.id) : table.insert(row));
        if (error) { save.disabled = false; status.textContent = `Could not save vendor: ${error.message}`; return; }
        state.edit = null; await window.woflReload();
      };
    }
    search.oninput = () => { state.q = search.value; drawList(); };
    drawList(); drawDetail();
    window.woflExportButtons(root, () => ({ title: 'Vendor directory', name: 'wofl-vendors',
      head: ['Vendor', 'TRN', 'Contact', 'Phone', 'Address', 'Status', 'Invoices', 'Paid'],
      rows: shown.map((v) => { const list = inPeriod(invoices(v.id)); return [v.name, v.not_vat ? 'Not VAT registered' : v.vendor_trn || '', v.contact_name || '', v.phone || '', v.address || '', v.active ? 'Active' : 'Archived', list.length, sum(list, (t) => t.amount)]; }), counts: [6] }), !D.vendors.length);
  }

  function requests() {
    const box = el('div', null, root, 'adm-cards');
    el('p', 'Staff proposals cannot be used on expenses until you approve them.', box, 'adm-muted');
    const list = [...D.vendorRequests].sort((a, b) => (b.status === 'pending') - (a.status === 'pending'));
    if (!list.length) el('p', 'No vendor requests yet.', box, 'adm-empty');
    list.forEach((r) => {
      const item = el('article', null, box, 'adm-request');
      el('strong', r.requested_name, item);
      el('p', `${r.requested_trn ? `TRN ${r.requested_trn}` : 'Not VAT registered'} · requested by ${who(r.user_id)}`, item, 'adm-muted');
      if (r.status !== 'pending') {
        el('p', r.status === 'approved' ? `Approved as ${r.approved_name || r.requested_name}` : `Rejected${r.decision_reason ? `: ${r.decision_reason}` : ''}`, item, 'adm-muted');
        return;
      }
      const fields = el('div', null, item, 'adm-toolbar');
      const name = U.field(fields, 'Vendor name', 'input', { value: r.requested_name, maxLength: 160 });
      const trn = U.field(fields, 'TRN (empty if not registered)', 'input', { value: r.requested_trn || '', maxLength: 40 });
      const reason = U.field(fields, 'Reason (only to reject)', 'input', { maxLength: 500 });
      const acts = el('div', null, item, 'adm-inline'), status = el('p', '', item, 'adm-msg bad');
      const decide = async (action) => {
        const changed = name.value.trim() !== r.requested_name || trn.value.trim() !== (r.requested_trn || '');
        if (action === 'approve' && changed) action = 'approve_modified';
        if (action === 'reject' && !reason.value.trim()) { status.textContent = 'Enter a reason before rejecting.'; reason.focus(); return; }
        if (action !== 'reject' && !name.value.trim()) { status.textContent = 'Enter the vendor name.'; return; }
        if (!await window.confirmAdminAction(`${action === 'reject' ? 'Reject' : 'Approve'} ${name.value.trim()}?`)) return;
        const { error } = await sb().rpc('decide_vendor_request', { p_request_id: r.id, p_action: action, p_name: action === 'approve_modified' ? name.value.trim() : null,
          p_vendor_trn: action === 'approve_modified' ? trn.value.trim() : null, p_reason: action === 'reject' ? reason.value.trim() : null });
        if (error) { status.textContent = `Could not save decision: ${error.message}`; return; }
        await window.woflReload();
      };
      button(acts, 'Approve', () => decide('approve'), 'btn btn-small btn-primary');
      button(acts, 'Reject', () => decide('reject'), 'btn btn-small btn-danger');
    });
  }

  window.woflOpenVendor = (id) => { if (!D.vendors.some((v) => v.id === id)) return; Object.assign(state, { tab: 'directory', id, edit: null, filter: 'All', q: '' }); paint(); U.go('vendors'); };
  window.addEventListener('wofl-admin-data', async (event) => {
    D = { ...event.detail, all: event.detail.vendors, vendors: event.detail.vendors.filter((v) => !v.credit && !v.merged_into) }; paint();
    try {
      const [rows, changes] = await Promise.all([
        U.every(() => sb().from('master_history').select('*').eq('table_name', 'vendors').order('recorded_at', { ascending: false }).order('id', { ascending: false })),
        U.every(() => sb().from('change_requests').select('*').eq('status', 'pending').order('id'))]);
      history = group(rows, (h) => h.record_id); waiting = changes;
      if (!state.edit && !(document.activeElement && root.contains(document.activeElement))) paint();
    } catch (_) { /* profiles still work without history */ }
  });
  window.addEventListener('wofl-admin-error', (event) => { if (!D) root.textContent = `Could not load vendors: ${event.detail}`; });
})();
