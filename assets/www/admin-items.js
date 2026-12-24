/* Admin -> Items: catalogue, item profiles, staff requests, units and item rules. */
(function () {
  const U = window.woflUI, host = document.getElementById('admView-items'), sb = window.woflClient;
  if (!sb || !U || !host) return;
  const { el, money, round, sum, group, newest, button } = U;
  let D = null, I = null, turn = 0;
  const state = { tab: 'items', q: '', category: '', filter: 'Active', id: null, edit: null };
  const root = el('div', null, host, 'adm-page');
  el('p', 'Loading items…', root, 'adm-empty');

  const unit = (id) => I.uoms.find((u) => u.id === id) || {};
  const pack = (x) => (x.item_type === 'service' ? 'Service' : `${Number(x.pack_size)} ${unit(x.uom_id).name || ''}`);
  const who = (uid) => (D && D.names.get(uid)) || 'Staff';
  const cats = () => (I.company.categories || []);
  const pairs = (x) => [['', 'Choose category'], ...cats().flatMap((c) => (c.inactive && x.category !== c.name ? [] : c.subcategories || []).map((s) => [`${c.name}|||${s}`, `${c.name} › ${s}`]))];
  const lines = () => newest((D ? D.txns : []).filter((t) => t.type === 'expense' && !t.deleted_at)).flatMap((t) => (t.line_items || []).map((l) => ({ ...l, t })));
  const waiting = () => I.uoms.filter((x) => x.status === 'pending').length + I.items.filter((x) => x.status === 'pending').length + I.requests.length;
  const fail = (box, error) => { box.textContent = error.message || String(error); box.classList.add('bad'); };
  const save = async (query, status) => { const { error } = await query; if (error) { fail(status, error); return false; } await load(); return true; };

  async function load() {
    const mine = ++turn;
    try {
      const [items, uoms, requests, company, rules] = await Promise.all([
        U.every(() => sb.from('items').select('*').order('name').order('id')), U.every(() => sb.from('uoms').select('*').order('name').order('id')),
        U.every(() => sb.from('item_requests').select('*').eq('status', 'pending').order('id')),
        sb.from('company').select('categories').eq('id', 1).maybeSingle(), sb.from('wofl_rules').select('*').maybeSingle()]);
      if (mine !== turn) return;
      I = { items, uoms, requests, company: company.data || {}, rules: rules.data || {} };
      U.badge('items', waiting()); paint();
    } catch (error) { if (mine === turn) root.textContent = `Could not load items: ${error.message || error}`; }
  }

  function paint() {
    root.replaceChildren();
    const approved = I.items.filter((x) => x.status === 'approved'), used = lines(), year = `${new Date().getFullYear()}-`;
    U.tiles(root, [['Active items', String(approved.filter((x) => x.active !== false).length)], ['Services', String(approved.filter((x) => x.item_type === 'service').length)],
      ['Bought this year, excl. VAT', sum(used.filter((l) => l.t.txn_date.startsWith(year)), (l) => l.total)], ['Waiting for you', String(waiting()), waiting() ? 'bad' : '']]);
    U.tabs(root, [['items', 'Items'], ['requests', waiting() ? `Requests (${waiting()})` : 'Requests'], ['units', 'Units'], ['rules', 'Rules']], state.tab, (key) => { state.tab = key; paint(); });
    ({ items: catalogue, requests: queue, units, rules })[state.tab](used);
  }

  function catalogue(used) {
    const tools = el('div', null, root, 'adm-toolbar');
    const search = U.field(tools, 'Search', 'input', { type: 'search', value: state.q, placeholder: 'Item name' }); search.parentElement.classList.add('adm-grow');
    U.select(tools, 'Category', [['', 'All categories'], ...cats().map((c) => [c.name, c.name])], state.category, (e) => { state.category = e.target.value; drawList(); });
    U.select(tools, 'Show', ['Active', 'Inactive', 'All'].map((n) => [n, n]), state.filter, (e) => { state.filter = e.target.value; drawList(); });
    button(tools, 'Add item', () => { state.edit = 'new'; drawDetail(); }, 'btn btn-small btn-primary');
    const view = U.split(root), bought = group(used, (l) => l.itemId);
    let shown = [];
    function drawList() {
      shown = I.items.filter((x) => x.status === 'approved' && (state.filter === 'All' || (x.active !== false) === (state.filter === 'Active'))
        && (!state.category || x.category === state.category) && x.name.toLowerCase().includes(state.q.toLowerCase()));
      view.list.replaceChildren();
      if (!shown.length) el('p', 'No item matches.', view.list, 'adm-empty');
      shown.forEach((x) => {
        const row = button(view.list, null, () => { state.id = x.id; state.edit = null; drawList(); drawDetail(); }, 'adm-item');
        row.toggleAttribute('aria-current', x.id === state.id);
        const copy = el('span', null, row);
        el('strong', x.name, copy);
        el('small', [pack(x), x.subcategory, x.active === false && 'Inactive'].filter(Boolean).join(' · '), copy);
        el('b', money(x.price), row);
      });
    }
    function drawDetail() {
      const box = view.detail, x = I.items.find((i) => i.id === state.id);
      box.replaceChildren();
      view.show(!!(x || state.edit));
      if (state.edit) return form(box, state.edit === 'new' ? {} : x);
      if (!x) { el('p', 'Choose an item to see its prices and purchases.', box, 'adm-empty'); return; }
      button(box, 'Back to list', () => { state.id = null; drawList(); drawDetail(); }, 'linkbtn adm-back');
      const head = el('header', null, box, 'adm-panel-head'), title = el('div', null, head);
      el('h2', x.name, title);
      el('p', [pack(x), x.category && `${x.category} › ${x.subcategory}`, x.active === false ? 'Inactive' : 'Active'].filter(Boolean).join(' · '), title, 'adm-muted');
      button(el('div', null, head), 'Edit', () => { state.edit = x.id; drawDetail(); });
      const list = bought.get(x.id) || [];
      U.tiles(box, [['List price per pack', +x.price], ['Last paid', list[0] ? +list[0].price : '—'], ['Packs bought', sum(list, (l) => l.qty)], ['Spent excl. VAT', sum(list, (l) => l.total)]]);
      el('h3', 'Price by vendor', box);
      const vendors = [...group(list, (l) => l.t.vendor || 'No vendor')];
      U.table(box, { head: ['Vendor', 'Last price', 'Lowest', 'Purchases', 'Last bought'], counts: [3], empty: 'Not bought yet.',
        rows: vendors.map(([name, g]) => [name, +g[0].price, Math.min(...g.map((l) => +l.price)), g.length, g[0].t.txn_date]).sort((a, b) => a[1] - b[1]),
      });
      el('h3', 'Purchases', box);
      U.table(box, { head: ['Date', 'Vendor', 'Person', 'Quantity', 'Price', 'Total'], rows: list.map((l) => [l.t.txn_date, l.t.vendor || '', who(l.t.user_id), +l.qty, +l.price, +(l.total ?? l.qty * l.price)]),
        onRow: (i) => window.woflOpenEntry(list[i].t), empty: 'No purchases yet.' });
    }
    function form(box, x) {
      el('h2', x.id ? `Edit ${x.name}` : 'Add item', box);
      const f = el('form', null, box, 'adm-form');
      const name = U.field(f, 'Name', 'input', { value: x.name || '', required: true });
      const type = U.select(f, 'Type', [['goods', 'Goods'], ['service', 'Service']], x.item_type || 'goods');
      const uom = x.id ? null : U.select(f, 'Unit', I.uoms.filter((u) => u.status === 'approved').map((u) => [u.id, u.name]), '');
      if (uom) uom.selectedIndex = 0;
      const size = x.id ? null : U.field(f, 'Packing size', 'input', { type: 'number', step: 'any', min: '0', value: '1' });
      const price = U.field(f, 'Price per pack', 'input', { type: 'number', step: '0.01', min: '0', value: x.price ?? '', required: true });
      const cat = U.select(f, 'Category', pairs(x), x.category ? `${x.category}|||${x.subcategory}` : '');
      const check = el('label', null, f, 'adm-check'), active = el('input', null, check);
      active.type = 'checkbox'; active.checked = x.active !== false; check.append(' Active (staff can use it)');
      const status = el('p', '', f, 'adm-msg');
      const acts = el('div', null, f, 'adm-inline');
      const submit = el('button', x.id ? 'Save item' : 'Add item', acts, 'btn btn-small btn-primary'); submit.type = 'submit';
      button(acts, 'Cancel', () => { state.edit = null; drawDetail(); });
      f.onsubmit = async (event) => {
        event.preventDefault();
        const [category, subcategory] = cat.value.split('|||');
        const row = { name: name.value.trim(), item_type: type.value, price: +price.value, category: category || null, subcategory: subcategory || null, active: active.checked };
        if (!row.name || price.value === '' || !subcategory) return fail(status, { message: 'Fill in the name, price and category.' });
        if (!x.id) {
          Object.assign(row, { uom_id: uom.value, pack_size: type.value === 'service' ? 1 : +size.value, status: 'approved' });
          if (!row.uom_id || !(row.pack_size > 0)) return fail(status, { message: 'Choose a unit and packing size.' });
          const close = window.woflSimilar(row.name, I.items.filter((i) => i.status === 'approved'));
          if (close.length && !await window.confirmAdminAction(`Similar already exists: ${close.join(', ')}. Add anyway?`)) return;
        }
        state.edit = null;
        if (!await save(x.id ? sb.from('items').update(row).eq('id', x.id) : sb.from('items').insert(row), status)) state.edit = x.id || 'new';
      };
    }
    search.oninput = () => { state.q = search.value; drawList(); };
    drawList(); drawDetail();
    const actions = el('div', null, root, 'adm-toolbar');
    button(actions, 'Download item lines (Excel)', () => {
      const rows = lines().map((l) => ({ Date: l.t.txn_date, Vendor: l.t.vendor, Invoice: l.t.invoice_number, Category: l.category || l.t.category, Subcategory: l.subcategory || l.t.subcategory, Item: l.name, UOM: l.uom, Packing: l.packSize, Qty: l.qty, 'Price excl. VAT': l.price, Total: l.total, 'Recorded by': l.t.recorded_by }));
      const head = ['Date', 'Vendor', 'Invoice', 'Category', 'Subcategory', 'Item', 'UOM', 'Packing', 'Qty', 'Price excl. VAT', 'Total', 'Recorded by'];
      window.woflExcel({ title: 'Item lines', name: 'wofl-item-lines', head, rows: rows.map((row) => head.map((h) => row[h] ?? '')) }).catch((error) => alert(`Could not create the file: ${error.message || error}`));
    });
    el('p', 'Item list', actions, 'adm-muted');
    window.woflExportButtons(actions, () => ({ title: 'Item list', name: 'wofl-items', head: ['Item', 'Type', 'Pack', 'Category', 'Subcategory', 'Price', 'Status'],
      rows: shown.map((x) => [x.name, x.item_type, pack(x), x.category || '', x.subcategory || '', +x.price, x.active === false ? 'Inactive' : 'Active']) }), !shown.length);
  }

  // A unit's base unit and how many base units make one.
  function conversion(parent, x) {
    const base = U.select(parent, 'Base unit', [['', 'This is a base unit'], ...I.uoms.filter((b) => b.status === 'approved' && !b.base_id && b.id !== x.id).map((b) => [b.id, b.name])], x.base_id || '');
    const factor = U.field(parent, 'Base units in 1', 'input', { type: 'number', step: 'any', value: +(x.factor || 1) });
    return () => ({ base_id: base.value || null, factor: +factor.value });
  }

  function queue() {
    const box = el('div', null, root, 'adm-cards');
    if (!waiting()) el('p', 'Nothing is waiting for you.', box, 'adm-empty');
    const card = (tagText, title, note) => {
      const c = el('article', null, box, 'adm-request'), head = el('div', null, c, 'adm-inline');
      el('span', tagText, head, 'adm-tag is-warn'); el('strong', title, head);
      if (note) el('p', note, c, 'adm-muted');
      return c;
    };
    const decide = (c, table, id, extra, yes = 'Approve') => {
      const fields = el('div', null, c, 'adm-toolbar'), reason = U.field(fields, 'Reason (only to reject)');
      const acts = el('div', null, c, 'adm-inline'), status = el('p', '', c, 'adm-msg');
      button(acts, yes, () => save(sb.from(table).update({ status: 'approved', ...extra() }).eq('id', id), status), 'btn btn-small btn-primary');
      button(acts, 'Reject', () => (reason.value.trim() ? save(sb.from(table).update({ status: 'rejected', reason: reason.value.trim() }).eq('id', id), status) : fail(status, { message: 'Enter a reason before rejecting.' })), 'btn btn-small btn-danger');
    };
    I.uoms.filter((u) => u.status === 'pending').forEach((u) => { const c = card('New unit', u.name); decide(c, 'uoms', u.id, conversion(el('div', null, c, 'adm-toolbar'), u)); });
    I.items.filter((x) => x.status === 'pending').forEach((x) => {
      const near = window.woflSimilar(x.name, I.items.filter((i) => i.status === 'approved'));
      const c = card(`New ${x.item_type === 'service' ? 'service' : 'item'}`, x.name, [unit(x.uom_id).name, `requested by ${who(x.created_by)}`, near.length && `similar: ${near.join(', ')}`].filter(Boolean).join(' · '));
      const fields = el('div', null, c, 'adm-toolbar');
      const cat = U.select(fields, 'Category', pairs(x), x.category ? `${x.category}|||${x.subcategory}` : '');
      const size = U.field(fields, 'Packing size', 'input', { type: 'number', step: 'any', value: +x.pack_size });
      const price = U.field(fields, 'Price per pack', 'input', { type: 'number', step: '0.01', value: +x.price });
      decide(c, 'items', x.id, () => { const [category, subcategory] = cat.value.split('|||'); return { category: category || null, subcategory: subcategory || null, pack_size: +size.value, price: +price.value }; });
    });
    I.requests.forEach((r) => {
      const x = I.items.find((i) => i.id === r.item_id) || {}, p = r.proposed || {};
      const c = card(r.kind === 'edit' ? 'Edit' : 'Make inactive', x.name || 'Item', r.details);
      const changes = [['Name', x.name, p.name], ['Unit', unit(x.uom_id).name, unit(p.uom_id).name], ['Packing', x.pack_size, p.pack_size], ['Price', x.price, p.price], ['Category', x.category && `${x.category} / ${x.subcategory}`, p.category && `${p.category} / ${p.subcategory}`]].filter(([, , next]) => next !== undefined && next !== '' && next !== null);
      const facts = el('dl', null, c, 'adm-facts');
      changes.forEach(([k, from, to]) => { el('dt', k, facts); const dd = el('dd', null, facts); el('s', String(from ?? 'empty'), dd); dd.append(' → '); el('b', String(to), dd); });
      decide(c, 'item_requests', r.id, () => ({}), r.kind === 'edit' ? 'Approve' : 'Make inactive');
    });
  }

  function units() {
    const box = el('div', null, root, 'adm-cards');
    el('p', '1 unit = the number entered × its base unit. Changes apply to new entries only.', box, 'adm-muted');
    I.uoms.filter((u) => u.status === 'approved').forEach((u) => {
      const row = el('div', null, box, 'adm-request adm-toolbar');
      el('strong', u.name, row, 'adm-unit');
      const value = conversion(row, u), status = el('p', '', null, 'adm-msg');
      button(row, 'Save', () => save(sb.from('uoms').update(value()).eq('id', u.id), status));
      row.append(status);
    });
  }

  function rules() {
    const box = el('div', null, root, 'adm-note');
    const check = el('label', null, box, 'adm-check'), required = el('input', null, check);
    required.type = 'checkbox'; required.checked = !!I.rules.items_required; check.append(' Every new expense needs an item');
    const pct = U.field(box, 'Flag a price rise above (%)', 'input', { type: 'number', min: '1', step: 'any', value: I.rules.price_jump_pct || 10 });
    const status = el('p', '', box, 'adm-msg');
    required.onchange = () => save(sb.from('wofl_rules').update({ items_required: required.checked }).eq('id', 1), status);
    pct.onchange = () => (+pct.value > 0 ? save(sb.from('wofl_rules').update({ price_jump_pct: +pct.value }).eq('id', 1), status) : fail(status, { message: 'Enter a number above zero.' }));
  }

  window.woflOpenItem = (id) => { if (!I || !I.items.some((x) => x.id === id && x.status === 'approved')) return; Object.assign(state, { tab: 'items', id, edit: null, filter: 'All', q: '', category: '' }); paint(); U.go('items'); };
  window.addEventListener('wofl-admin-data', (event) => { D = event.detail; load(); });
  window.addEventListener('wofl-published', load);
  window.addEventListener('wofl-admin-error', (event) => { if (!I) root.textContent = `Could not load items: ${event.detail}`; });
})();
