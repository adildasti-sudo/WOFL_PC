// Plan settings: every driver of the workbook's Settings sheet, edited as a draft and saved together with the budget it produces.
let planDraft = null;
const planOpen = new Set(['Budget lines']);
// compares values whatever order the database returns their keys in
const stable = v => JSON.stringify(v, (k, x) => x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map(key => [key, x[key]])) : x);
const sameValue = (x, y) => stable(x) === stable(y);
function planSettings({ h, ok, sb, money, sum, monthName, saveSetup, reload, draw, setup, budget, bank, saveForecastPlan }) {
  if (!setup.assumptions) return [h('p', { className: 'msg' }, 'Settings are not loaded yet. Run the assumptions.sql file made by cashdesk-db/import_assumptions.py in Supabase.')];
  const fromSaved = () => JSON.parse(JSON.stringify({ a: setup.assumptions, channels: setup.channels, weights: setup.weights || [1, 1, 1, 1, 1, 1, 1], accounts: setup.accounts, types: setup.types, sites: setup.sites }));
  // an untouched draft is thrown away, so the screen always shows the latest saved values
  if (!planDraft || sameValue(planDraft.d, planDraft.base)) planDraft = { d: fromSaved(), base: fromSaved() };
  const { d, base } = planDraft, a = d.a, everyone = [...a.branches, a.headOffice], box = h('div', { className: 'settings' });
  const num = v => { const t = String(v).replace(/[,%\s]/g, ''); return t === '' ? 0 : Number(t); };
  // one input bound to obj[key]; percent shows 0.28 as 28
  const inp = (obj, key, { kind = 'num', label = '', after = update } = {}) => {
    const shown = obj[key] === null || obj[key] === undefined ? '' : kind === 'pct' ? +(obj[key] * 100).toFixed(6) : obj[key];
    const i = h('input', { type: 'text', inputMode: kind === 'text' ? 'text' : 'decimal', value: shown, ariaLabel: label, autocomplete: 'off', className: kind });
    i.onchange = () => {
      const v = kind === 'text' || kind === 'month' ? i.value.trim() : num(i.value);
      if ((kind !== 'text' && kind !== 'month' && !Number.isFinite(v)) || (kind === 'month' && !/^\d{4}-(0[1-9]|1[0-2])$/.test(v))) { i.classList.add('bad'); return; }
      i.classList.remove('bad');
      obj[key] = kind === 'optional' && i.value.trim() === '' ? null : kind === 'pct' ? v / 100 : v;
      after();
    };
    if (kind === 'optional' && obj[key] === null) i.placeholder = 'auto';
    return i;
  };
  const pick = (obj, key, options, label, after = render) => {
    const s = h('select', { ariaLabel: label }, options.map(o => { const [v, t] = Array.isArray(o) ? o : [o, o]; return h('option', { value: v }, t); }));
    s.value = obj[key]; s.onchange = () => { obj[key] = s.value; after(); };
    return s;
  };
  const grid = (head, rows) => h('div', { className: 'card scroll' }, h('table', {}, h('thead', {}, h('tr', {}, head.map(x => h('th', {}, x)))), h('tbody', {}, rows.map(r => h('tr', {}, r.map(c => h('td', {}, c)))))));
  const button = (text, go) => h('button', { type: 'button', onclick: () => { go(); render(); } }, text);
  const section = (title, hint, ...body) => {
    const el = h('details', { className: 'card', open: planOpen.has(title) }, h('summary', {}, title), hint ? h('p', { className: 'hint' }, hint) : '', ...body);
    el.ontoggle = () => planOpen[el.open ? 'add' : 'delete'](title);
    return el;
  };
  let monthHeads = [];
  // a block pasted from Excel fills the month cells to the right and below
  const spreadsheet = (el, lists) => {
    el.onpaste = e => {
      const at = e.target.dataset, text = e.clipboardData.getData('text/plain').replace(/[\r\n]+$/, '');
      if (at.row === undefined || !/[\t\n]/.test(text)) return;
      e.preventDefault();
      text.split(/\r?\n/).forEach((line, r) => line.split('\t').forEach((v, c) => {
        const list = lists[+at.row + r], col = +at.col + c, x = num(v);
        if (list && col < a.months.length && Number.isFinite(x)) list[col] = x;
      }));
      render();
    };
    return el;
  };
  const monthCell = (list, row, col, label) => { const i = inp(list, col, { label: `${label}, ${monthHeads[col]}` }); i.dataset.row = row; i.dataset.col = col; return i; };

  const status = h('div', { className: 'changes' }), message = h('span', { className: 'msg', role: 'status' });
  const saved = new Map(budget.map(b => [b.day.slice(0, 7) + '|' + b.line, +b.amount]));
  let calculated = [], changed = [];
  function recalc() {
    calculated = books.budget(a);
    changed = calculated.filter(r => Math.abs(r.amount - (saved.get(r.day.slice(0, 7) + '|' + r.line) || 0)) > 1);
  }
  function update() {
    recalc();
    const dirty = !sameValue(d, base);
    const lines = [...new Set(changed.map(r => r.line))];
    status.replaceChildren(h('b', {}, dirty ? 'Unsaved changes' : 'No unsaved changes'), h('span', {}, changed.length ? ` · saving will change ${changed.length} budget figures` : ' · budget matches these settings'),
      changed.length ? h('details', {}, h('summary', {}, 'Show what changes'), grid(['Line', 'Figures that change', 'Saved total', 'New total', 'Difference'], lines.map(l => {
        const list = changed.filter(r => r.line === l), was = sum(list.map(r => saved.get(r.day.slice(0, 7) + '|' + l) || 0)), now = sum(list.map(r => r.amount));
        return [l, `${list.length}: ${list.map(r => monthName(r.day.slice(0, 7))).join(', ')}`, money(was), money(now), money(now - was)];
      }))) : '');
  }
  // budget figures that no longer match the saved settings were typed in Edit budget
  const typed = new Set(books.budget(setup.assumptions).filter(r => Math.abs(r.amount - (saved.get(r.day.slice(0, 7) + '|' + r.line) || 0)) > 1).map(r => r.day + r.line));
  const agree = h('input', { type: 'checkbox' }), agreeText = h('span', {}), agreeRow = h('label', { hidden: true }, agree, agreeText);
  async function save() {
    message.textContent = '';
    if (box.querySelector('.bad')) { message.textContent = 'Fix the cells marked in red first.'; return; }
    try {
      recalc();
      const old = fromSaved(), known = new Set(books.checkSettings(old.a, old.channels, old.weights));
      const bad = books.checkSettings(a, d.channels, d.weights).filter(x => !known.has(x));
      if (bad.length) { message.textContent = bad.join(' '); return; }
      const lost = changed.filter(r => typed.has(r.day + r.line)).length;
      if (lost && !agree.checked) { agreeRow.hidden = false; agreeText.textContent = ` Replace ${lost} figures typed in Edit budget`; message.textContent = 'Tick the box to continue.'; return; }
      // stop if someone else, or another screen, changed what this save would overwrite
      const now = Object.fromEntries(ok(await sb.from('cd_setup').select('*')).map(r => [r.key, r.value]));
      const keys = ['channels', 'weights', 'accounts', 'types', 'sites'], edited = keys.filter(k => !sameValue(d[k], base[k]));
      const clash = [...edited.map(k => [k, base[k]]), ['assumptions', base.a]].filter(([k, v]) => now[k] !== undefined && !sameValue(now[k], v)).map(x => x[0]);
      if (clash.length) { message.textContent = `Not saved: ${clash.join(', ')} changed since you opened this screen. Press Discard changes, then make your edit again.`; return; }
      // the budget goes first: if it fails, the settings stay as they were and Save can be pressed again
      ok(await sb.from('cd_budget').upsert(calculated, { onConflict: 'day,line' }));
      const snapshot = { assumptions: a, channels: d.channels, weights: d.weights, accounts: d.accounts, types: d.types, sites: d.sites };
      if (saveForecastPlan) await saveForecastPlan(snapshot);
      else for (const [key, value] of [...edited.map(k => [k, d[k]]), ['assumptions', a]]) await saveSetup(key, value);
      planDraft = null; await reload(); draw();
    } catch (e) { message.textContent = e.message; }
  }

  function render() {
    monthHeads = a.months.map(m => monthName(m));
    recalc();
    const amounts = new Map(calculated.map(r => [r.day.slice(0, 7) + '|' + r.line, r.amount]));
    const methods = l => ['Monthly', 'Same every month', 'Annual', 'Growth % m/m', ...(l.role === 'cost' ? ['% of sales'] : []), ...(a.lists[l.name] ? ['Cost list'] : [])];
    const lineRows = a.lines.map((l, row) => {
      const basis = l.method === 'Annual' ? inp(l, 'annual', { label: `${l.name} annual amount` }) : l.method === '% of sales' || l.method === 'Growth % m/m' ? inp(l, 'rate', { kind: 'pct', label: `${l.name} rate %` })
        : l.method === 'Same every month' ? inp(l.values, 0, { label: `${l.name} monthly amount`, after: render }) : '';
      // cells that a method works out are shown, not typed
      const gross = i => sum(a.lines.filter(x => x.role === 'sales').map(x => x.method === 'Monthly' ? x.values[i] : x.method === 'Annual' ? x.annual / 12 : x.values[0]));
      const shown = i => l.method === 'Annual' ? l.annual / 12 : l.method === '% of sales' ? l.rate * gross(i) : l.method === 'Same every month' ? l.values[0]
        : l.method === 'Growth % m/m' ? l.values[0] * (1 + l.rate) ** i : sum(a.lists[l.name].items.map(x => x.amount)) / (a.lists[l.name].per === 'year' ? 12 : 1);
      const pickMethod = pick(l, 'method', methods(l), `${l.name} method`);
      return [h('b', {}, l.name), pickMethod, basis, ...a.months.map((m, i) => l.method === 'Monthly' ? monthCell(l.values, row, i, l.name) : h('span', { className: 'auto' }, money(shown(i))))];
    });
    const results = ['Sales', 'Commission', ...a.lines.filter(l => l.role === 'cost').map(l => l.name), 'Capex', 'Owner funding', 'Loans (net in)'];
    const lineTable = spreadsheet(grid(['Line', 'Method', 'Amount or %', ...monthHeads], lineRows), a.lines.map(l => l.method === 'Monthly' ? l.values : null));
    const funding = [['owner', 'Owner funding'], ['capex', 'Capex'], ['loanRepay', 'Loan repayments'], ['vatAccrued', 'VAT accrued'], ['vatPaid', 'VAT paid']];
    const fundingTable = spreadsheet(grid(['Line', ...monthHeads], funding.map(([key, label], row) => [h('b', {}, label), ...a.months.map((m, i) => monthCell(a.funding[key], row, i, label))])), funding.map(f => a.funding[f[0]]));
    const splitNames = a.lines.filter(l => l.role === 'cost').map(l => l.name);
    const splitRows = splitNames.map(name => {
      const s = a.split[name] ||= { basis: 'sales', pct: {} }, list = s.basis === 'list' ? books.listShares(a, name) : null, total = list ? sum(Object.values(list)) : 0;
      const cells = everyone.map(b => s.basis === 'fixed' ? inp(s.pct, b, { kind: 'pct', label: `${name} share for ${b}` })
        : h('span', { className: 'auto' }, list ? (total ? (100 * (list[b] || 0) / total).toFixed(1) + '%' : '0%') : 'by sales'));
      // Expo's own share also drives the Expo rules when the line is split by sales
      if (s.basis === 'sales' && a.expo.rules[name]) cells[everyone.indexOf(a.branches[3])] = h('span', {}, 'by sales; Expo rule uses ', inp(s.pct, a.branches[3], { kind: 'pct', label: `${name} Expo rule share` }), '%');
      const fixed = sum(everyone.map(b => s.pct[b] || 0));
      return [h('b', {}, name), pick(s, 'basis', [['sales', 'Sales share'], ['fixed', 'Fixed %'], ...(a.lists[name] ? [['list', 'From cost list']] : [])], `${name} split`), ...cells,
        s.basis === 'fixed' && Math.abs(fixed - 1) > 0.001 ? h('span', { className: 'msg' }, (fixed * 100).toFixed(1) + '%, not 100%') : ''];
    });
    const places = [...everyone, `${a.branches[1]} + ${a.branches[2]}`];
    const listBlocks = Object.entries(a.lists).map(([name, list]) => h('div', {}, h('h4', {}, `${name}: ${money(sum(list.items.map(x => x.amount)))} a ${list.per}`),
      grid(['Item', `AED a ${list.per}`, 'Branch', ''], list.items.map((item, i) => [inp(item, 'name', { kind: 'text', label: 'Item' }), inp(item, 'amount', { label: item.name + ' amount', after: render }),
        pick(item, 'branch', places.includes(item.branch) ? places : [...places, item.branch], item.name + ' branch'), button('Remove', () => list.items.splice(i, 1))])),
      button('+ Add item', () => list.items.push({ name: '', amount: 0, branch: a.headOffice }))));
    const rules = Object.entries(a.expo.rules).map(([name, r]) => [h('b', {}, name), pick(r, 'treatment', ['Monthly while running', 'Allocate over tenure', 'Off'], name + ' treatment'),
      inp(r, 'monthly', { kind: 'optional', label: name + ' monthly override' }), inp(r, 'total', { kind: 'optional', label: name + ' tenure total override' }), inp(r, 'months', { label: name + ' allocation months' })]);
    const general = [['minCash', 'Minimum cash buffer (AED)', 'num', 'Monthly warns below this'], ['dueSoon', 'Due soon window (days)', 'num', 'Plan summary alert'], ['commTol', 'Commission difference allowed (AED)', 'num', 'Aggregators check'],
      ['daysBasis', 'Days basis', 'num', 'Kept, not used yet'], ['discount', 'Feasibility discount rate %', 'pct', 'Kept, not used yet'], ['hurdle', 'Feasibility hurdle IRR %', 'pct', 'Kept, not used yet'], ['payback', 'Maximum payback (months)', 'num', 'Kept, not used yet']];
    const addName = (label, add) => { const i = h('input', { type: 'text', ariaLabel: label, placeholder: label }); return h('div', { className: 'bar' }, i, button('+ Add', () => i.value.trim() && add(i.value.trim()))); };
    const monthInput = h('input', { type: 'month', ariaLabel: 'Additional budget month' });
    monthInput.min = a.months[0] || new Date().toISOString().slice(0, 7);
    const addMonth = button('+ Add month', () => {
      const value = monthInput.value;
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(value)) { message.textContent = 'Choose a valid month first.'; return; }
      if (a.months.includes(value)) { message.textContent = `${monthName(value)} is already in the planning horizon.`; return; }
      const oldLength = a.months.length, index = a.months.findIndex(m => m > value), at = index < 0 ? oldLength : index;
      a.months.splice(at, 0, value);
      for (const line of a.lines) {
        if (!Array.isArray(line.values)) line.values = [];
        while (line.values.length < oldLength) line.values.push(0);
        line.values.splice(at, 0, 0);
      }
      for (const values of Object.values(a.funding || {})) {
        if (!Array.isArray(values)) continue;
        while (values.length < oldLength) values.push(0);
        values.splice(at, 0, 0);
      }
      monthInput.value = '';
      message.textContent = `${monthName(value)} added to the planning horizon. Save and update budget to publish it.`;
    });
    const used = t => bank.some(b => b.type === t);

    box.replaceChildren(
      section('General', '', grid(['Setting', 'Value', 'Where it applies'], general.map(([k, label, kind, where]) => [label, inp(a.general, k, { kind, label }), where]))),
      section('Planning horizon', 'Add a future month here before entering its monthly budget values. New months start at zero and remain a draft until you save the settings.', h('div', { className: 'bar planning-month-add' }, monthInput, addMonth), h('p', { className: 'hint' }, `${a.months.length} month${a.months.length === 1 ? '' : 's'} currently configured · through ${a.months.at(-1) ? monthName(a.months.at(-1)) : 'not set'}`)),
      section('Budget lines', 'Choose a method per line. With Monthly you type each month, and you can paste a block from Excel. Grey figures are worked out. Rent follows the cheques and commission follows the branch percentages.', lineTable),
      section('Branch commission in the budget', '', grid(['Branch', 'Commission % of sales'], a.branches.map(b => [b, inp(a.commission, b, { kind: 'pct', label: b + ' commission %' })]))),
      section('Sales channels and commission', 'Used for actual commission, expected payouts and the Aggregators check.', grid(['Channel', 'Commission %'], d.channels.map(c => [c.name, inp(c, 'rate', { kind: 'pct', label: c.name + ' commission %' })])),
        addName('New channel', n => d.channels.some(c => c.name.toLowerCase() === n.toLowerCase()) || d.channels.push({ name: n, rate: 0 }))),
      section('Day of week sales weights', 'Spreads a month of sales over its days. A day with 2 gets twice the sales of a day with 1.', grid(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'], [d.weights.map((w, i) => inp(d.weights, i, { label: 'Weight ' + i }))])),
      section('Cost split by branch', 'How each cost is shared. This also changes the total: a share given to Expo is charged only under the Expo rules below.', grid(['Cost', 'Split by', ...everyone, 'Check'], splitRows)),
      section('Cost lists: utilities, AMC, payroll, licences', 'A list changes the budget when its line uses the Cost list method, and the branch split when that uses From cost list.', listBlocks),
      section('Expo operating rules', 'Leave an override empty to work it out.', h('div', { className: 'grid' },
        h('label', {}, 'Expo runs', pick(a.expo, 'mode', ['Revenue months', 'Fixed tenure'], 'Expo mode')), h('label', {}, 'Start month (yyyy-mm)', inp(a.expo, 'start', { kind: 'month', label: 'Expo start month' })), h('label', {}, 'Tenure (months)', inp(a.expo, 'tenure', { label: 'Expo tenure' }))),
        grid(['Cost', 'Treatment', 'Monthly override', 'Tenure total override', 'Allocation months'], rules)),
      section('Funding, capex, loans and VAT', 'VAT figures are kept for reference and do not change the budget.', fundingTable),
      section('Budget these settings produce', 'Rent is not listed: it comes from the cheques.', grid(['Line', ...monthHeads], results.map(l => [h('b', {}, l), ...a.months.map(m => money(amounts.get(m + '|' + l) || 0))]))),
      section('Bank accounts, entry types and sites', 'Opening balances are at the model start.', grid(['Account', 'Opening balance'], d.accounts.map(x => [x.name, inp(x, 'opening', { label: x.name + ' opening balance' })])),
        addName('New bank or cash account', n => d.accounts.some(x => x.name === n) || d.accounts.push({ name: n, opening: 0 })),
        grid(['Bank entry type', 'Money', ''], d.types.map((t, i) => [t.name, t.name === 'Cash deposit' || used(t.name) ? t.dir : pick(t, 'dir', ['In', 'Out', 'Either'], t.name + ' direction'), used(t.name) ? 'in use' : button('Remove', () => d.types.splice(i, 1))])),
        addName('New entry type', n => d.types.some(t => t.name === n) || d.types.push({ name: n, dir: 'Either' })),
        h('p', {}, 'Sites: ' + d.sites.join(', ')), addName('New site', n => d.sites.includes(n) || d.sites.push(n))),
      section('Reference tables from the workbook', 'Saved here so they are in one place. No screen calculates with them yet.', (a.ref || []).map(t => h('div', {}, h('h4', {}, t.title),
        grid([...t.cols, ''], t.rows.map((r, i) => [...t.cols.map((c, j) => inp(r, j, { kind: 'text', label: c })), button('Remove', () => t.rows.splice(i, 1))])), button('+ Add row', () => t.rows.push(t.cols.map(() => '')))))));
    update();
  }
  render();
  const bar = h('div', { className: 'card settings-bar' }, status, h('div', { className: 'bar' }, h('button', { type: 'button', className: 'main', onclick: save }, 'Save and update budget'),
    h('button', { type: 'button', onclick: async () => { planDraft = null; await reload(); draw(); } }, 'Discard changes'), agreeRow, message));
  return [bar, box];
}
