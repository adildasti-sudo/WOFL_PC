// WOFL Cash Desk: its own screens on its own database tables. No workbook involved.
(() => {
const main = document.getElementById('main'), cfg = window.CASHDESK_CLOUD;
const sb = supabase.createClient(cfg.url, cfg.anonKey, { auth: { storageKey: 'wofl-cashdesk-auth', detectSessionInUrl: false } });
const h = (tag, props, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.flat()); return e; };
const ok = ({ data, error }) => { if (error) throw error; return data; };
const money = n => (+n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const today = () => new Date(Date.now() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
const nice = d => new Date(d + 'T00:00').toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: '2-digit' });
const sum = a => a.reduce((t, x) => t + (+x || 0), 0);
let setup, sales, bank, tab = 'Home';

async function all(table) {
  const out = [];
  for (let from = 0; ; from += 1000) {
    const rows = ok(await sb.from(table).select('*').order('day').order('id').range(from, from + 999));
    out.push(...rows); if (rows.length < 1000) return out;
  }
}
async function reload() {
  setup = Object.fromEntries(ok(await sb.from('cd_setup').select('*')).map(r => [r.key, r.value]));
  if (!setup.channels) throw new Error('No data yet. Run the import file in Supabase.');
  [sales, bank] = await Promise.all([all('cd_sales'), all('cd_bank')]);
}
const gross = s => sum(Object.values(s.amounts));
const net = s => sum(setup.channels.map(c => (s.amounts[c.name] || 0) * (1 - c.rate)));
const cash = s => Object.entries(s.amounts).reduce((t, [k, v]) => t + (k.toUpperCase() === 'CASH' ? v : 0), 0);
const balance = a => +a.opening + sum(bank.filter(b => b.account === a.name).map(b => (+b.money_in || 0) - (+b.money_out || 0)));
const waiting = () => sales.filter(s => !s.deposit_ref && cash(s) > 0);

const field = (label, type = 'text', options) => {
  const i = options ? h('select', {}, options.map(o => new Option(o || '—', o))) : h('input', { type, inputMode: type === 'text' ? 'text' : '', autocomplete: 'off' });
  if (type === 'number') Object.assign(i, { step: '0.01', min: '0', inputMode: 'decimal' });
  return [h('label', {}, label, i), i];
};
// table: cols = [title, value(row), isNumber]
const table = (cols, rows, pick) => h('div', { className: 'card scroll' }, h('table', {},
  h('thead', {}, h('tr', {}, cols.map((c, n) => h('th', { className: (c[2] ? 'n' : '') + (n ? '' : ' first') }, c[0])))),
  h('tbody', {}, rows.map(r => {
    const tr = h('tr', {}, cols.map((c, n) => h('td', { className: (c[2] ? 'n' : '') + (n ? '' : ' first') }, String(c[1](r) ?? ''))));
    if (pick) { tr.tabIndex = 0; tr.onclick = () => pick(r); tr.onkeydown = e => { if (e.key === 'Enter') pick(r); }; }
    return tr;
  }))));

// shared save / delete bar: blocks double taps, shows database errors, redraws on success
function form(body, save, remove) {
  const msg = h('span', { className: 'msg', role: 'status' }), btn = h('button', { className: 'main' }, 'Save');
  const bar = h('div', { className: 'bar' }, btn, msg);
  const f = h('form', { className: 'card' }, body, bar);
  const run = async job => {
    btn.disabled = true; msg.textContent = 'Saving…';
    try { await job(); await reload(); draw(); }
    catch (e) { msg.textContent = e.code === '23505' ? 'That date and branch is already entered.' : e.message; btn.disabled = false; }
  };
  f.onsubmit = e => { e.preventDefault(); run(save); };
  if (remove) bar.append(h('button', { type: 'button', onclick: () => draw() }, 'Cancel'),
    h('button', { type: 'button', onclick: e => { if (e.target.textContent === 'Delete') e.target.textContent = 'Tap again to delete'; else run(remove); } }, 'Delete'));
  return f;
}
const write = async (name, row, id) => {
  const res = ok(await (id ? sb.from(name).update(row).eq('id', id) : sb.from(name).insert(row)).select('id'));
  if (!res.length) throw new Error('This entry no longer exists. Reload the page.');
};

const screens = {
  Home() {
    const month = today().slice(0, 7), m = sales.filter(s => s.day.startsWith(month));
    const card = (t, v) => h('div', { className: 'card' }, h('div', {}, t), h('div', { className: 'big' }, money(v)));
    return [h('div', { className: 'grid' }, setup.accounts.map(a => card(a.name + ' balance', balance(a))),
      card('Sales this month', sum(m.map(gross))), card('Net after commission', sum(m.map(net))), card('Cash not yet deposited', sum(waiting().map(cash)))),
    table([['Branch', b => b], ['Gross', b => money(sum(m.filter(s => s.branch === b).map(gross))), 1], ['Net', b => money(sum(m.filter(s => s.branch === b).map(net))), 1]], setup.branches)];
  },
  Sales(row) {
    const [dl, day] = field('Date', 'date'), [bl, branch] = field('Branch', '', setup.branches);
    const inputs = setup.channels.map(c => [c.name, ...field(c.name, 'number')]), [nl, notes] = field('Notes');
    const total = h('b'), add = () => { total.textContent = 'Total ' + money(sum(inputs.map(x => x[2].value))); };
    const fill = r => { day.value = r.day; branch.value = r.branch; inputs.forEach(x => { x[2].value = r.amounts[x[0]] ?? ''; }); notes.value = r.notes || ''; };
    if (row) fill(row); else {
      // next missing day and branch after the latest entry, never in the future
      const last = sales.at(-1)?.day, done = sales.filter(s => s.day === last).map(s => s.branch), active = setup.branches.filter(b => sales.slice(-40).some(s => s.branch === b)), left = active.find(b => !done.includes(b));
      const next = last && new Date(Date.parse(last) + 864e5).toISOString().slice(0, 10);
      day.value = !last ? today() : left || next > today() ? last : next;
      branch.value = left && last ? left : active[0] || setup.branches[0];
    }
    const f = form([h('div', { className: 'grid', oninput: add }, dl, bl, inputs.map(x => x[1]), nl), total], async () => {
      const amounts = Object.fromEntries(inputs.filter(x => +x[2].value).map(x => [x[0], +x[2].value]));
      if (!day.value || !Object.keys(amounts).length) throw new Error('Enter a date and at least one amount.');
      await write('cd_sales', { day: day.value, branch: branch.value, amounts, notes: notes.value || null }, row?.id);
    }, row && (async () => { ok(await sb.from('cd_sales').delete().eq('id', row.id)); }));
    day.onchange = branch.onchange = () => { const r = !row && sales.find(s => s.day === day.value && s.branch === branch.value); if (r) draw(r); };
    add();
    return [f, table([['Date', r => nice(r.day)], ['Branch', r => r.branch], ...setup.channels.filter(c => sales.some(s => s.amounts[c.name])).map(c => [c.name, r => r.amounts[c.name] ? money(r.amounts[c.name]) : '', 1]),
      ['Total', r => money(gross(r)), 1], ['Deposit', r => r.deposit_ref || '']], sales.slice(-120).reverse(), draw)];
  },
  Deposit() {
    const [dl, day] = field('Deposit date', 'date'), [al, account] = field('Into account', '', setup.accounts.map(a => a.name));
    const [ml, amount] = field('Amount banked', 'number'), [rl, ref] = field('Slip reference'), [nl, notes] = field('Notes');
    day.value = today();
    const rows = waiting().map(s => ({ s, box: h('input', { type: 'checkbox' }) })), info = h('p');
    const picked = () => rows.filter(x => x.box.checked);
    const calc = () => {
      const t = sum(picked().map(x => cash(x.s))), diff = (+amount.value || 0) - t;
      info.textContent = `Ticked cash sales ${money(t)}` + (amount.value ? ` · difference ${money(diff)}` : '');
    };
    const list = h('div', {}, rows.map(x => h('label', { className: 'pick' }, x.box, `${nice(x.s.day)} · ${x.s.branch} · ${money(cash(x.s))}`)));
    const f = form([h('div', { className: 'grid' }, dl, al, ml, rl, nl), info, h('b', {}, 'Which cash sales are in this deposit?'), list], async () => {
      if (!(+amount.value > 0)) throw new Error('Enter the amount banked.');
      ok(await sb.rpc('cd_deposit', { p_day: day.value, p_account: account.value, p_amount: +amount.value, p_ref: ref.value.trim(), p_notes: notes.value || null, p_sales: picked().map(x => x.s.id) }));
    });
    f.oninput = calc; calc();
    return [f];
  },
  Bank(row) {
    const [dl, day] = field('Date', 'date'), [al, account] = field('Account', '', setup.accounts.map(a => a.name));
    const [tl, type] = field('Type', '', setup.types.map(t => t.name)), [ml, amount] = field('Amount', 'number');
    const [wl, way] = field('Direction', '', ['In', 'Out']), [cl, category] = field('Channel / category', '', ['', ...setup.categories]);
    const [sl, site] = field('Site', '', ['', ...setup.sites]), [pl, payee] = field('Payee'), [rl, ref] = field('Invoice / cheque / ref');
    const [bl, stmt] = field('Bank statement date', 'date'), [nl, notes] = field('Notes');
    const direction = () => { const d = setup.types.find(t => t.name === type.value)?.dir; way.disabled = d !== 'Either'; if (way.disabled) way.value = d; };
    type.onchange = direction;
    if (row) {
      for (const [i, v] of [[day, row.day], [account, row.account], [type, row.type], [category, row.category], [site, row.site], [payee, row.payee], [ref, row.ref], [stmt, row.stmt_date], [notes, row.notes]]) {
        if (v && i.options && ![...i.options].some(o => o.value === v)) i.add(new Option(v, v));
        i.value = v || '';
      }
      amount.value = row.money_in || row.money_out;
    } else day.value = today();
    direction(); if (row && way.disabled === false) way.value = row.money_in ? 'In' : 'Out';
    const f = form(h('div', { className: 'grid' }, dl, al, tl, wl, ml, cl, sl, pl, rl, bl, nl), async () => {
      if (!day.value || !(+amount.value > 0)) throw new Error('Enter a date and an amount.');
      await write('cd_bank', { day: day.value, account: account.value, type: type.value, category: category.value || null, site: site.value || null, payee: payee.value || null,
        money_in: way.value === 'In' ? +amount.value : null, money_out: way.value === 'Out' ? +amount.value : null, stmt_date: stmt.value || null, ref: ref.value || null, notes: notes.value || null }, row?.id);
    }, row && (async () => { ok(await sb.from('cd_bank').delete().eq('id', row.id)); }));
    const run = Object.fromEntries(setup.accounts.map(a => [a.name, +a.opening])), after = new Map();
    for (const b of bank) after.set(b.id, run[b.account] = (run[b.account] || 0) + (+b.money_in || 0) - (+b.money_out || 0));
    return [f, table([['Date', r => nice(r.day)], ['Account', r => r.account], ['Type', r => r.type], ['Channel', r => r.category], ['In', r => r.money_in && money(r.money_in), 1],
      ['Out', r => r.money_out && money(r.money_out), 1], ['Balance', r => money(after.get(r.id)), 1], ['Payee / notes', r => r.payee || r.notes]], bank.slice(-200).reverse(), draw)];
  },
};

function draw(row) {
  if (row instanceof Event) row = undefined;
  const nav = h('nav', {}, h('button', { onclick: () => { location.href = '../admin.html'; } }, 'Admin'),
    Object.keys(screens).map(n => h('button', { className: n === tab ? 'on' : '', onclick: () => { tab = n; draw(); } }, n)));
  main.replaceChildren(nav, ...screens[tab](row), h('p', {}, h('a', { href: '../cashdesk/index.html' }, 'Open the old workbook view')));
  if (row) scrollTo(0, 0);
}

async function open() {
  const { session } = ok(await sb.auth.getSession());
  if (!session) return signIn('');
  if (!ok(await sb.from('cashdesk_admins').select('user_id')).length) { await sb.auth.signOut(); return signIn('This account has no Cash Desk access.'); }
  await reload(); draw();
}
function fail(e) {
  main.replaceChildren(h('p', { className: 'msg' }, 'Could not open: ' + e.message), h('a', { href: '../cashdesk/index.html' }, 'Open the old workbook view'));
}
function signIn(text) {
  const [el, email] = field('Email', 'email'), [pl, pass] = field('Password', 'password'), msg = h('p', { className: 'msg' }, text);
  const f = h('form', { className: 'card' }, h('div', { className: 'grid' }, el, pl), h('div', { className: 'bar' }, h('button', { className: 'main' }, 'Sign in')), msg);
  f.onsubmit = async e => {
    e.preventDefault();
    const { error } = await sb.auth.signInWithPassword({ email: email.value.trim(), password: pass.value });
    if (error) msg.textContent = error.message; else open().catch(fail);
  };
  main.replaceChildren(f);
}
open().catch(fail);
})();
