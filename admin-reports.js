/* Admin: change approvals and staff reports */
(function () {
  const cfg = window.WOFL_CLOUD, main = document.getElementById('admMain');
  const sb = window.supabase.createClient(cfg.url, cfg.anonKey, { auth: { storageKey: 'wofl-petty-cash-auth', detectSessionInUrl: false } });
  const el = (tag, text, parent, cls) => { const e = document.createElement(tag); if (text != null) e.textContent = text; if (cls) e.className = cls; if (parent) parent.appendChild(e); return e; };
  const money = (n) => Number(n || 0).toLocaleString('en', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const box = el('div'); main.prepend(box);
  const card = (title) => { const c = el('div', null, box, 'adm-card'); el('h2', title, c); return c; };
  const reqs = card('Changes waiting for approval'), reqList = el('div', null, reqs);
  const rep = card('Staff report');
  const month = el('input', null, rep); month.type = 'month';
  el('p', 'Leave the month empty for all time.', rep, 'sub');
  const out = el('div', null, rep); out.style.overflowX = 'auto';
  let txns = [], names = new Map();

  async function all(table) {
    const rows = [];
    for (let i = 0; ; i += 1000) {
      const { data, error } = await sb.from(table).select('*').order('user_id').range(i, i + 999).order(table === 'transactions' ? 'uid' : 'user_id');
      if (error) throw error;
      rows.push(...data);
      if (data.length < 1000) return rows;
    }
  }
  const table = (parent, head) => { const t = el('table', null, parent, 'adm-table'), r = el('tr', null, t); head.forEach((h) => el('th', h, r)); return t; };
  const row = (t, cells) => { const r = el('tr', null, t); cells.forEach((c) => el('td', c, r)); return r; };
  const describe = (t) => `${t.txn_date} · ${t.type} · ${money(t.amount)} · ${[t.category, t.subcategory, t.employee_name, t.notes].filter(Boolean).join(' / ')} · ${(t.attachments || []).length} receipt(s)`;

  async function loadRequests() {
    const { data, error } = await sb.from('change_requests').select('*').eq('status', 'pending').order('created_at');
    reqList.textContent = error ? error.message : data.length ? '' : 'Nothing waiting.';
    (data || []).forEach((c) => {
      const d = el('div', null, reqList, 'adm-step2');
      el('strong', `${names.get(c.user_id) || c.user_id}: ${c.new_row.deleted_at ? 'DELETE' : 'EDIT'}`, d);
      el('p', `Now: ${describe(c.old_row)}`, d);
      if (!c.new_row.deleted_at) el('p', `Requested: ${describe(c.new_row)}`, d);
      [['Approve', true, 'btn-primary'], ['Reject', false, 'btn-secondary']].forEach(([label, ok, cls]) => {
        el('button', label, d, `btn btn-small ${cls}`).onclick = async () => {
          const { error: e } = await sb.rpc('decide_change', { req: c.id, ok });
          if (e) return alert(e.message);
          if (ok) {
            const keep = new Set((c.new_row.deleted_at ? [] : c.new_row.attachments).map((a) => a.id));
            const gone = c.old_row.attachments.filter((a) => a.path && !keep.has(a.id)).map((a) => a.path);
            if (gone.length) await sb.storage.from('receipts').remove(gone);
          }
          load();
        };
      });
    });
  }

  function render() {
    out.textContent = '';
    const list = txns.filter((t) => !t.deleted_at && (!month.value || t.txn_date.startsWith(month.value)));
    const sum = new Map();
    names.forEach((n, id) => sum.set(id, { received: 0, expense: 0, transfer: 0 }));
    list.forEach((t) => { if (sum.has(t.user_id)) sum.get(t.user_id)[t.type] += Number(t.amount); });
    const t = table(out, ['Staff (tap)', 'Received', 'Spent', 'Transferred', month.value ? 'Net' : 'Balance']);
    const total = { received: 0, expense: 0, transfer: 0 };
    const cells = (name, s) => [name, money(s.received), money(s.expense), money(s.transfer), money(s.received - s.expense - s.transfer)];
    const detail = el('div', null, out);
    sum.forEach((s, id) => {
      Object.keys(total).forEach((k) => { total[k] += s[k]; });
      row(t, cells(names.get(id), s)).onclick = () => showStaff(detail, names.get(id), list.filter((x) => x.user_id === id));
    });
    row(t, cells('TOTAL', total)).style.fontWeight = '700';
    el('h2', 'Spending by category', out);
    const cats = new Map();
    list.filter((x) => x.type === 'expense').forEach((x) => cats.set(x.category || 'Other', (cats.get(x.category || 'Other') || 0) + Number(x.amount)));
    const ct = table(out, ['Category', 'AED']);
    [...cats].sort((a, b) => b[1] - a[1]).forEach(([k, v]) => row(ct, [k, money(v)]));
  }

  function showStaff(parent, name, list) {
    parent.textContent = '';
    el('h2', `${name}: ${list.length} entries`, parent);
    const t = table(parent, ['Entry', 'Receipts']);
    list.sort((a, b) => b.txn_date.localeCompare(a.txn_date)).forEach((x) => {
      const cell = el('td', null, row(t, [describe(x)]));
      (x.attachments || []).filter((a) => a.path && !a.archived).forEach((a, i) => {
        const b = el('button', `View ${i + 1}`, cell, 'linkbtn');
        b.onclick = async () => {
          const { data, error } = await sb.storage.from('receipts').createSignedUrl(a.path, 300);
          if (error) return alert(error.message);
          location.href = data.signedUrl;
        };
      });
    });
    parent.scrollIntoView();
  }

  async function load() {
    try {
      const [t, profiles, settings] = await Promise.all([all('transactions'), sb.from('profiles').select('user_id,email'), sb.from('user_settings').select('user_id,profile')]);
      txns = t;
      names = new Map((profiles.data || []).map((p) => [p.user_id, p.email]));
      (settings.data || []).forEach((s) => { if (s.profile && s.profile.fullName) names.set(s.user_id, s.profile.fullName); });
      render(); await loadRequests();
    } catch (e) { out.textContent = `Could not load: ${e.message}`; }
  }
  month.onchange = render;
  const start = () => { if (!main.classList.contains('hidden')) load(); };
  new MutationObserver(start).observe(main, { attributes: true, attributeFilter: ['class'] });
  start();
})();
