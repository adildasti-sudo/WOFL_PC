/* Admin: building blocks shared by Reports, Vendors and Items. */
(function () {
  const el = (tag, text, parent, cls) => { const e = document.createElement(tag); if (text != null) e.textContent = text; if (cls) e.className = cls; if (parent) parent.appendChild(e); return e; };
  const money = (n) => Number(n || 0).toLocaleString('en', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const round = (n) => Math.round(Number(n || 0) * 100) / 100;
  const sum = (list, value) => round(list.reduce((total, x) => total + Number(value(x) || 0), 0));
  const group = (list, key) => list.reduce((map, x) => { const k = key(x); if (!map.has(k)) map.set(k, []); map.get(k).push(x); return map; }, new Map());
  const newest = (list) => [...list].sort((a, b) => `${b.txn_date}${b.created_at || ''}`.localeCompare(`${a.txn_date}${a.created_at || ''}`));
  const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

  const button = (parent, text, onclick, cls = 'btn btn-small btn-secondary') => { const b = el('button', text, parent, cls); b.type = 'button'; b.onclick = onclick; return b; };
  const field = (parent, label, control = 'input', attrs = {}) => {
    const wrap = el('label', null, parent, 'adm-f');
    el('span', label, wrap);
    return Object.assign(el(control, null, wrap), attrs);
  };
  const select = (parent, label, options, value, onchange) => {
    const s = field(parent, label, 'select');
    options.forEach(([v, t]) => s.add(new Option(t, v)));
    s.value = value; s.onchange = onchange;
    return s;
  };

  // Numbers are shown with 2 decimals and aligned right; columns in `counts` are whole numbers.
  function table(parent, { head, rows, total, counts = [], onRow, cells = {}, limit = 200, empty = 'Nothing to show for this period.' }) {
    if (!rows.length) { el('p', empty, parent, 'adm-empty'); return; }
    const numeric = head.map((_, i) => rows.some((r) => typeof r[i] === 'number'));
    const t = el('table', null, el('div', null, parent, 'adm-table-wrap'), 'adm-table adm-grid-table');
    const tr = el('tr', null, el('thead', null, t));
    head.forEach((h, i) => el('th', h, tr, numeric[i] ? 'num' : ''));
    const body = el('tbody', null, t);
    const draw = (values, cls, index = -1) => {
      const r = el('tr', null, body, cls);
      values.forEach((v, i) => {
        const cell = el('td', typeof v === 'number' ? (counts.includes(i) ? String(v) : money(v)) : v, r, numeric[i] ? 'num' : '');
        cell.dataset.label = head[i];
        // A cell with its own list, such as a category name or a money column.
        const open = index >= 0 && cells[i] && v !== '' && v !== 0 && cells[i](index);
        if (open) {
          const b = button(cell, cell.firstChild.textContent, (e) => { e.stopPropagation(); open(); }, 'adm-cell-link');
          b.setAttribute('aria-label', `${head[i]}: ${b.textContent}. Show transactions`);
          cell.firstChild.remove();
        }
      });
      return r;
    };
    rows.slice(0, limit).forEach((values, i) => {
      const r = draw(values, undefined, i);
      if (!onRow) return;
      r.tabIndex = 0; r.setAttribute('role', 'button');
      r.onclick = () => onRow(i);
      r.onkeydown = (e) => { if (e.target !== r) return; if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onRow(i); } };
    });
    if (total) draw(total, 'adm-total');
    if (rows.length > limit) el('p', `Showing ${limit} of ${rows.length} rows. Downloads include all of them.`, parent, 'adm-muted');
  }

  function tiles(parent, list) {
    const box = el('div', null, parent, 'adm-tiles');
    list.forEach(([name, value, tone, onclick]) => {
      const t = el(onclick ? 'button' : 'div', null, box, `adm-tile${tone ? ` is-${tone}` : ''}`);
      if (onclick) { t.type = 'button'; t.onclick = onclick; }
      el('span', name, t);
      el('strong', typeof value === 'number' ? money(value) : value, t);
    });
    return box;
  }

  function bars(parent, list) {
    const top = Math.max(0, ...list.map(([, v]) => v));
    if (!(top > 0)) return;
    const box = el('div', null, parent, 'adm-bars');
    list.forEach(([name, value, onclick]) => {
      const row = el(onclick ? 'button' : 'div', null, box, 'adm-bar');
      if (onclick) { row.type = 'button'; row.onclick = onclick; }
      el('span', name, row);
      el('i', null, el('div', null, row)).style.width = `${Math.max(1, value / top * 100)}%`;
      el('b', money(value), row);
    });
  }

  function tabs(parent, items, current, onpick) {
    const row = el('div', null, parent, 'adm-seg');
    items.forEach(([key, text]) => button(row, text, () => onpick(key), '').setAttribute('aria-pressed', key === current));
    return row;
  }

  // List on the left, profile on the right. Phones show one at a time.
  function split(parent) {
    const root = el('div', null, parent, 'adm-split');
    const list = el('div', null, root, 'adm-list'), detail = el('div', null, root, 'adm-detail');
    return { root, list, detail, show(open) { root.classList.toggle('is-open', open); } };
  }

  const go = (view) => document.querySelector(`.adm-sidebar [data-adm-view="${view}"]`).click();
  const badge = (view, n) => document.querySelectorAll(`[data-adm-view="${view}"] > span`).forEach((label) => {
    label.parentElement.querySelector('.adm-badge')?.remove();
    if (n) label.after(el('b', String(n), null, 'adm-badge'));
  });

  // Every row of a query, 1000 at a time.
  async function every(query) {
    const rows = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await query().range(from, from + 999);
      if (error) throw error;
      rows.push(...data);
      if (data.length < 1000) return rows;
    }
  }

  window.woflUI = { el, money, round, sum, group, newest, iso, button, field, select, table, tiles, bars, tabs, split, go, badge, every };
})();
