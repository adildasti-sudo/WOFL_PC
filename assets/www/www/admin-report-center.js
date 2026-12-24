/* Admin -> Reports: grouped menu, one report open at a time, filters, totals and downloads. */
(function () {
  const U = window.woflUI, host = document.getElementById('admView-reports');
  if (!U || !host) return;
  const { el, money, round, sum, group, newest, iso } = U;
  // Held here because it leaves the page whenever another report is opened.
  const audit = document.getElementById('auditBox');
  let D = null, extra = {}, turn = 0;
  const state = { id: 'statement', period: 'This month', from: '', to: '', person: '', variant: {} };

  const GROUPS = [
    ['Cash', ['statement', 'held', 'transfers', 'claims', 'close']],
    ['Spending', ['register', 'category', 'trends', 'compare', 'limits']],
    ['Purchases', ['vendor', 'vat', 'item', 'price']],
    ['People', ['staff', 'accounts']],
    ['Controls', ['receipts', 'duplicates', 'approvals', 'audit']]
  ];

  const span = (name) => {
    const d = new Date(), y = d.getFullYear(), m = d.getMonth();
    if (name === 'This month') return { from: iso(new Date(y, m, 1)), to: iso(new Date(y, m + 1, 0)) };
    if (name === 'Last month') return { from: iso(new Date(y, m - 1, 1)), to: iso(new Date(y, m, 0)) };
    if (name === 'This year') return { from: `${y}-01-01`, to: `${y}-12-31` };
    if (name === 'Last year') return { from: `${y - 1}-01-01`, to: `${y - 1}-12-31` };
    if (name === 'Custom dates') return { from: state.from, to: state.to };
    return { from: '', to: '' };
  };
  const within = (date, r) => (!r.from || date >= r.from) && (!r.to || date <= r.to);
  const mine = (uid) => !state.person || uid === state.person;
  const who = (uid) => D.names.get(uid) || 'Staff';
  const entries = () => D.txns.filter((t) => !t.deleted_at && mine(t.user_id));
  const inRange = () => entries().filter((t) => within(t.txn_date, span(state.period)));
  const spent = () => newest(inRange().filter((t) => t.type === 'expense'));
  const isInternal = (t) => (t.type === 'received' && t.source === 'transfer') || (t.type === 'transfer' && D.internal.has(`${t.user_id}|${t.uid}`));
  // Company view leaves out cash that only moved between app accounts. One person's view keeps it.
  const counted = (list) => (state.person ? list : list.filter((t) => !isInternal(t)));
  const moneyIn = (t) => (t.type === 'received' ? +t.amount : 0);
  const moneyOut = (t) => (t.type === 'received' ? 0 : +t.amount);
  const net = (t) => round(t.amount - (t.vat_amount || 0));
  const category = (t) => (window.woflMixed(t) ? 'Mixed' : [t.category, t.subcategory].filter(Boolean).join(' / '));
  const shares = (list) => list.flatMap((t) => window.woflSplit(t));
  const label = (t) => t.vendor || (t.type === 'expense' ? category(t) : t.type === 'received' ? (t.source_employee_name ? `From ${t.source_employee_name}` : 'Cash received') : `To ${t.employee_name || 'team member'}`);
  const openEntry = (list) => (i) => window.woflOpenEntry(list[i]);
  const periodName = () => { const r = span(state.period); return r.from || r.to ? `${r.from || 'Start'} to ${r.to || 'today'}` : 'All time'; };
  // Returns a click action that shows these transactions.
  const show = (title, list, when, action) => () => window.woflOpenList(title, newest(list), when === undefined ? periodName() : when, action);
  const expenses = (list) => list.filter((t) => t.type === 'expense');
  // One line per entry, showing only the amount that belongs to the chosen category; opening it shows the whole entry.
  const parts = (list, keep) => list.flatMap((t) => {
    const own = window.woflSplit(t).filter(keep);
    if (!own.length) return [];
    return [{ ...t, category: own[0].category, subcategory: own.length > 1 ? '' : own[0].subcategory, amount: sum(own, (s) => s.amount), vat_amount: sum(own, (s) => s.vat), full: t }];
  });
  const total = (head, rows, columns) => head.map((_, i) => (i === 0 ? 'Total' : columns.includes(i) ? sum(rows, (r) => r[i]) : ''));
  const accounts = () => [...new Set([...D.profiles.filter((p) => p.approved).map((p) => p.user_id), ...D.txns.map((t) => t.user_id)])].filter(mine);
  const policies = () => (D.company && D.company.policies) || {};

  const REPORTS = {
    statement: { name: 'Cash statement', hint: 'Money in, money out and balance', build() {
      const r = span(state.period), list = [...newest(counted(inRange()))].reverse();
      const opening = r.from ? sum(counted(entries().filter((t) => t.txn_date < r.from)), (t) => moneyIn(t) - moneyOut(t)) : 0;
      let balance = opening;
      const rows = list.map((t) => { balance = round(balance + moneyIn(t) - moneyOut(t)); return [t.txn_date, `${label(t)}${state.person ? '' : ` · ${who(t.user_id)}`}`, moneyIn(t) || '', moneyOut(t) || '', balance]; });
      const inn = sum(list, moneyIn), out = sum(list, moneyOut);
      const before = r.from ? counted(entries().filter((t) => t.txn_date < r.from)) : [];
      return { tiles: [['Money in', inn, 'good', show('Money in', list.filter(moneyIn))], ['Money out', out, 'bad', show('Money out', list.filter(moneyOut))], ['Closing balance', balance, '', show('All transactions', list)]],
        head: ['Date', 'Details', 'In', 'Out', 'Balance'], rows: [['', 'Opening balance', '', '', opening], ...rows], total: ['Total', '', inn, out, balance],
        onRow: (i) => (i ? window.woflOpenEntry(list[i - 1]) : show('Opening balance', before, `Before ${r.from || 'the start'}`)()) };
    } },
    held: { name: 'Cash held', hint: 'Cash each account holds at the end of the period', build() {
      const to = span(state.period).to, floats = policies().float_limits || {};
      const found = accounts().map((uid) => {
        const own = D.txns.filter((t) => !t.deleted_at && t.user_id === uid && within(t.txn_date, { to }));
        const of = (type) => sum(own.filter((t) => t.type === type), (t) => t.amount);
        const link = extra.links.find((l) => l.linked_user_id === uid), limit = link && floats[link.employee_uid];
        const held = round(of('received') - of('expense') - of('transfer'));
        return { own, row: [who(uid), of('received'), of('expense'), of('transfer'), held, limit != null ? +limit : 'No limit'] };
      }).filter(({ row }) => row[1] || row[2] || row[3]).sort((a, b) => b.row[4] - a.row[4]);
      const rows = found.map((x) => x.row), every = found.flatMap((x) => x.own), until = `Up to ${to || 'today'}`;
      const over = rows.filter((r) => typeof r[5] === 'number' && r[4] > r[5]).length;
      const of = (type) => (i) => show(`${rows[i][0]} · ${{ received: 'received', expense: 'spent', transfer: 'transferred' }[type]}`, found[i].own.filter((t) => t.type === type), until);
      return { tiles: [['Cash held', sum(rows, (r) => r[4]), '', show('Cash held', every, until)], ['People holding cash', String(rows.filter((r) => r[4] > 0).length)], ['Over float limit', String(over), over ? 'bad' : '']],
        head: ['Person', 'Received', 'Spent', 'Transferred', 'Cash held', 'Float limit'], rows, total: total(['', '', '', '', '', ''], rows, [1, 2, 3, 4]),
        onRow: (i) => show(rows[i][0], found[i].own, until)(), cells: { 1: of('received'), 2: of('expense'), 3: of('transfer') } };
    } },
    transfers: { name: 'Transfers', hint: 'Cash passed between people, with confirmation status', needs: ['requests'], build() {
      const r = span(state.period);
      const sent = inRange().filter((t) => t.type === 'transfer');
      const done = sent.map((t) => [t.txn_date, who(t.user_id), t.employee_name || 'Team member', D.internal.has(`${t.user_id}|${t.uid}`) ? 'Confirmed' : 'Recorded', +t.amount]);
      const open = extra.requests.filter((q) => ['pending', 'rejected', 'cancelled'].includes(q.status) && within(q.details.txn_date, r) && (mine(q.sender_user_id) || mine(q.receiver_user_id)))
        .map((q) => [q.details.txn_date, who(q.sender_user_id), who(q.receiver_user_id), { pending: 'Awaiting confirmation', rejected: 'Rejected', cancelled: 'Cancelled' }[q.status], +q.details.amount]);
      const facts = (x) => () => window.woflOpenFacts('Transfer request', [['Date', x[0]], ['From', x[1]], ['To', x[2]], ['Status', x[3]], ['Amount', `AED ${money(x[4])}`]]);
      const all = [...done.map((row, n) => ({ row, open: () => window.woflOpenEntry(sent[n]) })), ...open.map((row) => ({ row, open: facts(row) }))]
        .sort((a, b) => b.row[0].localeCompare(a.row[0]));
      const rows = all.map((x) => x.row);
      const waiting = open.filter((x) => x[3] === 'Awaiting confirmation');
      return { tiles: [['Transferred', sum(done, (x) => x[4]), '', show('Transfers', sent)], ['Awaiting confirmation', sum(waiting, (x) => x[4])], ['Waiting count', String(waiting.length)]],
        head: ['Date', 'From', 'To', 'Status', 'Amount'], rows, total: ['Completed', '', '', '', sum(done, (x) => x[4])], onRow: (i) => all[i].open() };
    } },
    claims: { name: 'Reimbursements', hint: 'Staff claims and what has been paid', needs: ['claims'], build() {
      const list = extra.claims.filter((c) => mine(c.claimant_user_id) && within(c.expense_date, span(state.period)));
      const of = (status) => sum(list.filter((c) => c.status === status), (c) => c.amount);
      const rows = list.map((c) => [c.expense_date, who(c.claimant_user_id), c.category, c.status, c.payment_reference || '', +c.amount]);
      return { tiles: [['Waiting for decision', of('submitted')], ['Approved, not paid', of('approved')], ['Paid', of('paid'), 'good']],
        head: ['Date', 'Person', 'Category', 'Status', 'Payment reference', 'Amount'], rows,
        total: ['Total', '', '', '', '', sum(list.filter((c) => !['rejected', 'cancelled'].includes(c.status)), (c) => c.amount)],
        onRow: (i) => { const x = list[i]; window.woflOpenFacts('Reimbursement claim', [['Amount', `AED ${money(x.amount)}`], ['Person', who(x.claimant_user_id)], ['Expense date', x.expense_date], ['Category', x.category], ['Description', x.description],
          ['Status', x.status], ['Reason', x.decision_reason], ['Paid on', x.paid_at && x.paid_at.slice(0, 10)], ['Payment reference', x.payment_reference]], x.attachments || []); } };
    } },
    close: { name: 'Month close', hint: 'Lock a finished month and record its balance', period: false, person: false, needs: ['closures'], build() {
      const list = extra.closures, last = list[0];
      return { tiles: [['Last closed', last ? last.closed_month.slice(0, 7) : 'None'], ['Balance at close', last ? +last.closing_balance : '—'], ['Months closed', String(list.length)]],
        head: ['Month', 'Closed on', 'Closing balance'], rows: list.map((c) => [c.closed_month.slice(0, 7), new Date(c.closed_at).toLocaleDateString('en-GB'), +c.closing_balance]),
        empty: 'No months have been closed yet.', before: closeForm,
        onRow: (i) => { const m = list[i].closed_month.slice(0, 7); show(`Month ${m}`, D.txns.filter((t) => !t.deleted_at && t.txn_date.startsWith(m)), 'Approved transactions')(); } };
    } },
    register: { name: 'Expense register', hint: 'Every approved expense', build() {
      const list = spent();
      const rows = list.map((t) => [t.txn_date, who(t.user_id), t.vendor || '—', t.invoice_number || '', category(t), net(t), +(t.vat_amount || 0), +t.amount]);
      const head = ['Date', 'Person', 'Vendor', 'Invoice', 'Category', 'Net', 'VAT', 'Gross'], foot = total(head, rows, [5, 6, 7]);
      const all = show('Expenses', list);
      return { tiles: [['Net', foot[5], '', all], ['VAT', foot[6], '', show('Expenses with VAT', list.filter((t) => +t.vat_amount > 0))], ['Gross', foot[7], '', all]], head, rows, total: foot, onRow: openEntry(list) };
    } },
    category: { name: 'By category', hint: 'Where the money goes', build() {
      const list = shares(spent()), all = sum(list, (s) => s.amount);
      const rows = [...group(list, (s) => `${s.category}\n${s.subcategory || 'General'}`)].map(([k, g]) => [...k.split('\n'), g.length, sum(g, (s) => s.amount)])
        .sort((a, b) => b[3] - a[3]).map((r) => [...r, all ? `${(r[3] / all * 100).toFixed(1)}%` : '—']);
      const cats = [...group(list, (s) => s.category)].map(([k, g]) => [k, sum(g, (s) => s.amount)]).sort((a, b) => b[1] - a[1]);
      const from = spent();
      const byCategory = (name) => show(name, parts(from, (s) => s.category === name));
      return { tiles: [['Spent', all, '', show('All expenses', from)], ['Categories', String(cats.length)], ['Largest', cats[0] ? cats[0][0] : '—', '', cats[0] && byCategory(cats[0][0])]], bars: cats.slice(0, 8).map(([k, v]) => [k, v, byCategory(k)]),
        head: ['Category', 'Subcategory', 'Lines', 'Amount', 'Share'], rows, counts: [2], total: ['Total', '', list.length, all, ''],
        onRow: (i) => show(`${rows[i][0]} · ${rows[i][1]}`, parts(from, (s) => s.category === rows[i][0] && (s.subcategory || 'General') === rows[i][1]))(), cells: { 0: (i) => byCategory(rows[i][0]) },
        note: 'Tap a category name for the whole category, or anywhere else on a row for that subcategory.' };
    } },
    trends: { name: 'Trends', hint: 'Money in and out over time', variants: [['month', 'By month'], ['day', 'By day']], build(v) {
      const r = span(state.period), list = counted(inRange()), width = v === 'day' ? 10 : 7;
      let balance = r.from ? sum(counted(entries().filter((t) => t.txn_date < r.from)), (t) => moneyIn(t) - moneyOut(t)) : 0;
      const rows = [...group([...list].sort((a, b) => a.txn_date.localeCompare(b.txn_date)), (t) => t.txn_date.slice(0, width))].map(([k, g]) => {
        const i = sum(g, moneyIn), o = sum(g, moneyOut); balance = round(balance + i - o); return [k, i, o, round(i - o), balance];
      });
      const out = sum(rows, (x) => x[2]);
      const of = (key) => list.filter((t) => t.txn_date.slice(0, width) === key);
      return { tiles: [['Money out', out, 'bad', show('Money out', list.filter(moneyOut))], [`Average per ${v === 'day' ? 'active day' : 'month'}`, rows.length ? round(out / rows.length) : 0], ['Money in', sum(rows, (x) => x[1]), 'good', show('Money in', list.filter(moneyIn))]],
        onRow: (i) => show(rows[i][0], of(rows[i][0]))(), cells: { 1: (i) => show(`${rows[i][0]} · money in`, of(rows[i][0]).filter(moneyIn)), 2: (i) => show(`${rows[i][0]} · money out`, of(rows[i][0]).filter(moneyOut)) },
        bars: rows.slice(-12).map((x) => [x[0], x[2], show(`${x[0]} · money out`, of(x[0]).filter(moneyOut))]), head: [v === 'day' ? 'Day' : 'Month', 'Money in', 'Money out', 'Difference', 'Balance'], rows,
        total: ['Total', sum(rows, (x) => x[1]), out, sum(rows, (x) => x[3]), balance] };
    } },
    compare: { name: 'Comparison', hint: 'This period against the one before. The current period is still running.', period: false, variants: [['month', 'Month'], ['year', 'Year']], build(v) {
      const names = v === 'year' ? ['This year', 'Last year'] : ['This month', 'Last month'];
      const [a, b] = names.map((n) => entries().filter((t) => within(t.txn_date, span(n))));
      const line = (name, pick) => { const x = pick(a), y = pick(b); return [name, x, y, round(x - y), y ? `${((x - y) / Math.abs(y) * 100).toFixed(1)}%` : '—']; };
      const cats = [...new Set(shares([...a, ...b].filter((t) => t.type === 'expense')).map((s) => s.category))];
      const rows = [line('Money in', (l) => sum(counted(l), moneyIn)), line('Money out', (l) => sum(counted(l), moneyOut)),
        ...cats.map((c) => line(`Expense: ${c}`, (l) => sum(shares(l.filter((t) => t.type === 'expense')).filter((s) => s.category === c), (s) => s.amount)))];
      const exp = line('', (l) => sum(l.filter((t) => t.type === 'expense'), (t) => t.amount));
      const picks = [(l) => counted(l).filter(moneyIn), (l) => counted(l).filter(moneyOut), ...cats.map((x) => (l) => parts(expenses(l), (s) => s.category === x))];
      const column = (n, list) => (i) => show(`${rows[i][0]} · ${names[n].toLowerCase()}`, picks[i](list), '');
      return { tiles: [[`Spent ${names[0].toLowerCase()}`, exp[1], '', show(`Spent ${names[0].toLowerCase()}`, expenses(a), '')], [`Spent ${names[1].toLowerCase()}`, exp[2], '', show(`Spent ${names[1].toLowerCase()}`, expenses(b), '')], ['Change', exp[4], exp[3] > 0 ? 'bad' : 'good']],
        head: ['Measure', ...names, 'Difference', 'Change'], rows, onRow: (i) => show(rows[i][0], picks[i]([...a, ...b]), names.join(' and '))(), cells: { 1: column(0, a), 2: column(1, b) } };
    } },
    limits: { name: 'Limits used', hint: 'Monthly category limits, per account', period: false, month: true, build() {
      const month = state.variant.limits || iso(new Date()).slice(0, 7), limits = policies().category_monthly_limits || {};
      const behind = [];
      const rows = [...group(entries().filter((t) => t.type === 'expense' && t.txn_date.startsWith(month)), (t) => t.user_id)].flatMap(([uid, list]) =>
        [...group(shares(list), (s) => s.category)].filter(([c]) => limits[c] != null && limits[c] !== '').map(([c, g]) => {
          const used = sum(g, (s) => s.amount), max = +limits[c];
          behind.push(parts(list, (s) => s.category === c));
          return [who(uid), c, used, max, round(max - used), max ? `${Math.round(used / max * 100)}%` : '—'];
        }));
      const over = rows.filter((r) => r[4] < 0).length, near = rows.filter((r) => r[4] >= 0 && r[2] >= r[3] * 0.8).length;
      return { tiles: [['Categories with a limit', String(Object.keys(limits).length)], ['Over limit', String(over), over ? 'bad' : ''], ['Above 80%', String(near)]],
        head: ['Person', 'Category', 'Spent', 'Limit', 'Left', 'Used'], rows, onRow: (i) => show(`${rows[i][0]} · ${rows[i][1]}`, behind[i], month)(), empty: Object.keys(limits).length ? 'No spending against a limit in this month.' : 'No category limits are set. Set them under People.' };
    } },
    vendor: { name: 'By vendor', hint: 'Cash paid to each vendor', build() {
      const groups = [...group(spent(), (t) => t.vendor_id || t.vendor || 'No vendor')].map(([key, g]) => ({ key, g }));
      const rows = groups.map(({ g }) => [g[0].vendor || 'No vendor', g[0].vendor_trn || '', g.length, sum(g, net), sum(g, (t) => t.vat_amount), sum(g, (t) => t.amount)]);
      const order = rows.map((_, i) => i).sort((a, b) => rows[b][5] - rows[a][5]), sorted = order.map((i) => rows[i]);
      const open = (i) => { const { key, g } = groups[order[i]]; show(sorted[i][0], g, periodName(), g[0].vendor_id ? { label: 'Open vendor profile', run: () => window.woflOpenVendor(key) } : null)(); };
      const every = spent();
      return { tiles: [['Vendors used', String(rows.length)], ['VAT', sum(rows, (r) => r[4]), '', show('Expenses with VAT', every.filter((t) => +t.vat_amount > 0))], ['Paid', sum(rows, (r) => r[5]), '', show('All expenses', every)]], bars: sorted.slice(0, 8).map((r, i) => [r[0], r[5], () => open(i)]),
        head: ['Vendor', 'TRN', 'Invoices', 'Net', 'VAT', 'Gross'], rows: sorted, counts: [2], total: ['Total', '', sum(rows, (r) => r[2]), sum(rows, (r) => r[3]), sum(rows, (r) => r[4]), sum(rows, (r) => r[5])],
        onRow: open };
    } },
    vat: { name: 'VAT register', hint: 'Invoices that carry VAT', build() {
      const list = spent().filter((t) => +t.vat_amount > 0);
      const rows = list.map((t) => [t.txn_date, t.vendor || '—', t.vendor_trn || '', t.invoice_number || '', net(t), +t.vat_amount, +t.amount]);
      const head = ['Date', 'Vendor', 'TRN', 'Invoice', 'Net', 'VAT', 'Gross'], foot = total(head, rows, [4, 5, 6]);
      const all = show('Invoices with VAT', list);
      return { tiles: [['Net', foot[4], '', all], ['Input VAT', foot[5], '', all], ['Gross', foot[6], '', all]], head, rows, total: foot, onRow: openEntry(list) };
    } },
    item: { name: 'By item', hint: 'What was bought, from item lines', build() {
      const lines = spent().flatMap((t) => t.line_items || []);
      const groups = [...group(lines, (l) => l.itemId || l.name).values()].sort((a, b) => sum(b, (l) => l.total) - sum(a, (l) => l.total));
      const rows = groups.map((g) => { const q = sum(g, (l) => l.qty), v = sum(g, (l) => l.total ?? l.qty * l.price); return [g[0].name, g[0].packSize ? `${g[0].packSize} ${g[0].uom || ''}` : g[0].uom || '', g.length, q, v, q ? round(v / q) : 0]; });
      // Each purchase shows what was paid for this item only, excluding VAT.
      const bought = (keys) => spent().flatMap((t) => { const own = (t.line_items || []).filter((l) => keys(l.itemId || l.name));
        return own.length ? [{ ...t, amount: sum(own, (l) => l.total ?? l.qty * l.price), vat_amount: 0, full: t }] : []; });
      const open = (i) => { const id = groups[i][0].itemId, key = id || groups[i][0].name; show(`${rows[i][0]} · excl. VAT`, bought((k) => k === key), periodName(), id ? { label: 'Open item profile', run: () => window.woflOpenItem(id) } : null)(); };
      return { tiles: [['Items bought', String(rows.length)], ['Lines', String(lines.length)], ['Spent excl. VAT', sum(rows, (r) => r[4]), '', show('Item purchases · excl. VAT', bought(() => true))]], bars: rows.slice(0, 8).map((r, i) => [r[0], r[4], () => open(i)]),
        head: ['Item', 'Pack', 'Purchases', 'Quantity', 'Spent excl. VAT', 'Average price'], rows, counts: [2], total: ['Total', '', lines.length, '', sum(rows, (r) => r[4]), ''],
        onRow: open, empty: 'No item lines in this period.' };
    } },
    price: { name: 'Price changes', hint: 'Lines flagged for a price rise at the same vendor', build() {
      const found = spent().flatMap((t) => (t.line_items || []).filter((l) => l.priceRise).map((l) => ({ t, l })));
      const rows = found.map(({ t, l }) => [t.txn_date, l.name, t.vendor || '', +l.lastPrice, +l.price, `+${l.priceRise}%`]);
      return { tiles: [['Price rises', String(rows.length), rows.length ? 'bad' : '', rows.length && show('Entries with a price rise', [...new Set(found.map((x) => x.t))])], ['Items affected', String(new Set(rows.map((r) => r[1])).size)], ['Extra paid', sum(found, ({ l }) => (l.price - l.lastPrice) * l.qty)]],
        head: ['Date', 'Item', 'Vendor', 'Previous price', 'New price', 'Rise'], rows, onRow: (i) => window.woflOpenEntry(found[i].t), empty: 'No price rises flagged in this period.' };
    } },
    staff: { name: 'Staff summary', hint: 'Cash in and out for each person', build() {
      const groups = [...group(inRange(), (t) => t.user_id)];
      const rows = groups.map(([uid, g]) => [who(uid), extra.team.filter((e) => e.user_id === uid && !e.deleted_at).map((e) => e.name).join(', '), g.length, sum(g, moneyIn), sum(g, moneyOut), sum(g, (t) => moneyIn(t) - moneyOut(t))]);
      const every = inRange(), of = (pick, word) => (i) => show(`${rows[i][0]} · ${word}`, groups[i][1].filter(pick));
      return { tiles: [['People', String(rows.length)], ['Money in', sum(rows, (r) => r[3]), 'good', show('Money in', every.filter(moneyIn))], ['Money out', sum(rows, (r) => r[4]), 'bad', show('Money out', every.filter(moneyOut))]],
        head: ['Person', 'Team', 'Entries', 'Money in', 'Money out', 'Difference'], rows, counts: [2], onRow: (i) => show(rows[i][0], groups[i][1])(), cells: { 3: of(moneyIn, 'money in'), 4: of(moneyOut, 'money out') } };
    }, needs: ['team'] },
    accounts: { name: 'App accounts', hint: 'Roles, sync and activity', period: false, build() {
      const people = D.profiles.filter((p) => mine(p.user_id));
      const rows = people.map((p) => [who(p.user_id), p.email, p.is_admin ? 'Admin' : 'Staff', p.approved ? 'Active' : p.approval_status === 'rejected' ? 'Rejected' : 'Pending',
        D.txns.filter((t) => t.user_id === p.user_id && !t.deleted_at).length, p.last_synced_at ? new Date(p.last_synced_at).toLocaleString('en-GB') : 'Never']);
      return { tiles: [['Accounts', String(rows.length)], ['Active', String(rows.filter((r) => r[3] === 'Active').length)], ['Never synced', String(rows.filter((r) => r[5] === 'Never').length)]],
        head: ['Person', 'Email', 'Role', 'Status', 'Entries', 'Last synced'], rows, counts: [4],
        onRow: (i) => show(rows[i][0], D.txns.filter((t) => !t.deleted_at && t.user_id === people[i].user_id), 'All time')() };
    } },
    receipts: { name: 'Missing receipts', hint: 'Expenses with nothing attached', build() {
      const all = spent(), list = all.filter((t) => !(t.attachments || []).length);
      const rows = list.map((t) => [t.txn_date, who(t.user_id), t.vendor || category(t), t.invoice_number || '', +t.amount]);
      const missing = show('Missing receipts', list);
      return { tiles: [['Missing', String(list.length), list.length ? 'bad' : 'good', missing], ['Amount', sum(list, (t) => t.amount), '', missing], ['Share of expenses', all.length ? `${Math.round(list.length / all.length * 100)}%` : '0%']],
        head: ['Date', 'Person', 'Details', 'Invoice', 'Amount'], rows, total: ['Total', '', '', '', sum(rows, (r) => r[4])], onRow: openEntry(list), empty: 'Every expense in this period has a receipt.' };
    } },
    duplicates: { name: 'Duplicate invoices', hint: 'Same vendor and invoice number entered more than once', build() {
      const key = (t) => `${t.vendor_id || t.vendor}|${String(t.invoice_number || '').replace(/\s/g, '').toLowerCase()}`;
      const repeats = group(D.txns.filter((t) => !t.deleted_at && t.type === 'expense' && t.invoice_number), key);
      const list = spent().filter((t) => t.invoice_number && repeats.get(key(t)).length > 1).sort((a, b) => key(a).localeCompare(key(b)));
      const rows = list.map((t) => [t.vendor || '—', t.invoice_number, t.txn_date, who(t.user_id), +t.amount]);
      const open = show('Repeated invoices', list);
      return { tiles: [['Repeated invoices', String(new Set(list.map(key)).size), list.length ? 'bad' : 'good', open], ['Entries', String(list.length), '', open], ['Their value', sum(list, (t) => t.amount), '', open]],
        head: ['Vendor', 'Invoice', 'Date', 'Person', 'Amount'], rows, onRow: openEntry(list), empty: 'No repeated invoice numbers in this period.' };
    } },
    approvals: { name: 'Approval history', hint: 'Expense requests and their outcomes', needs: ['changes'], build() {
      const list = extra.changes.filter((c) => mine(c.user_id) && within(iso(new Date(c.created_at)), span(state.period)));
      const count = (s) => String(list.filter((c) => c.status === s).length);
      const rows = list.map((c) => [iso(new Date(c.created_at)), who(c.user_id), !c.old_row ? 'New expense' : c.new_row.deleted_at ? 'Delete' : 'Edit', c.status.replace('_', ' '), c.decided_at ? iso(new Date(c.decided_at)) : '', c.decision_reason || '', +c.new_row.amount]);
      return { tiles: [['Pending', count('pending')], ['Approved', count('approved'), 'good'], ['Rejected', count('rejected'), 'bad']],
        head: ['Submitted', 'Person', 'Request', 'Status', 'Decided', 'Comment', 'Amount'], rows,
        onRow: (i) => { const x = list[i], entry = x.status === 'approved' && D.txns.find((t) => !t.deleted_at && t.user_id === x.user_id && t.uid === x.uid);
          if (entry) return window.woflOpenEntry(entry);
          const n = x.new_row;
          window.woflOpenFacts(`${rows[i][2]} · ${rows[i][3]}`, [['Amount', `AED ${money(n.amount)}`], ['Person', rows[i][1]], ['Date', n.txn_date], ['Category', [n.category, n.subcategory].filter(Boolean).join(' / ')], ['Invoice number', n.invoice_number],
            ['Notes', n.notes], ['Submitted', rows[i][0]], ['Decided', rows[i][4]], ['Comment', x.decision_reason]], n.attachments || []); } };
    } },
    audit: { name: 'Audit trail', hint: 'Who changed items, vendors, categories, users and rules', custom: true }
  };

  const SOURCES = {
    links: () => U.every(() => window.woflClient.from('employee_account_links').select('employee_uid,linked_user_id').order('employee_uid')),
    requests: () => U.every(() => window.woflClient.from('cash_transfer_requests').select('*').order('id', { ascending: false })),
    claims: () => U.every(() => window.woflClient.from('reimbursement_claims').select('*').order('expense_date', { ascending: false }).order('id')),
    closures: () => U.every(() => window.woflClient.from('month_closures').select('closed_month,closing_balance,closed_at').order('closed_month', { ascending: false })),
    team: () => U.every(() => window.woflClient.from('employees').select('*').order('user_id').order('uid')),
    changes: () => U.every(() => window.woflClient.from('change_requests').select('*').order('created_at', { ascending: false }))
  };
  REPORTS.held.needs = ['links'];

  function closeForm(parent) {
    const box = el('div', null, parent, 'adm-note');
    el('p', 'Closing records the company balance and locks every date through that month. Resolve pending approvals and transfer confirmations first. A closed month cannot be reopened.', box);
    const row = el('div', null, box, 'adm-toolbar'), now = new Date();
    const month = U.field(row, 'Month to close', 'input', { type: 'month', value: iso(new Date(now.getFullYear(), now.getMonth() - 1, 1)).slice(0, 7) });
    const status = el('p', '', box, 'adm-msg');
    U.button(row, 'Close month', async (e) => {
      const b = e.currentTarget;
      if (!month.value) { status.textContent = 'Choose a month to close.'; return; }
      if (!await window.confirmAdminAction(`Close ${month.value}? This permanently locks transaction dates through the end of that month.`)) return;
      b.disabled = true; status.textContent = 'Closing month…';
      const { error } = await window.woflClient.rpc('close_month', { p_month: `${month.value}-01` });
      if (error) { b.disabled = false; status.textContent = `Could not close the month: ${error.message}`; status.classList.add('bad'); return; }
      delete extra.closures; paint();
    }, 'btn btn-small btn-primary');
  }

  const root = el('div', null, host, 'adm-reports');
  el('p', 'Loading reports…', root, 'adm-empty');
  let rail, panel, jump;

  function frame() {
    root.replaceChildren();
    jump = U.select(root, 'Report', [], '', () => pick(jump.value));
    jump.parentElement.classList.add('adm-jump');
    rail = el('nav', null, root, 'adm-rail'); rail.setAttribute('aria-label', 'Reports');
    GROUPS.forEach(([title, ids]) => {
      const box = el('details', null, rail); box.open = title === 'Cash' || title === 'Spending' || ids.includes(state.id);
      el('summary', title, box);
      const set = el('optgroup', null, jump); set.label = title;
      ids.forEach((id) => { U.button(box, REPORTS[id].name, () => pick(id), '').dataset.report = id; set.append(new Option(REPORTS[id].name, id)); });
    });
    panel = el('section', null, root, 'adm-panel');
  }
  function pick(id) { state.id = id; paint(); }

  async function paint() {
    if (!D) return;
    const mineTurn = ++turn, id = state.id, report = REPORTS[id];
    jump.value = id;
    rail.querySelectorAll('[data-report]').forEach((b) => { const on = b.dataset.report === id; b.toggleAttribute('aria-current', on); if (on) b.parentElement.open = true; });
    panel.replaceChildren();
    const head = el('header', null, panel, 'adm-panel-head'), title = el('div', null, head);
    el('h2', report.name, title); el('p', report.hint, title, 'adm-muted');
    if (report.custom) { if (audit) { panel.append(audit); audit.hidden = false; } return; }

    const bar = el('div', null, panel, 'adm-toolbar');
    if (report.period !== false) {
      U.select(bar, 'Period', ['This month', 'Last month', 'This year', 'Last year', 'All time', 'Custom dates'].map((n) => [n, n]), state.period, (e) => { state.period = e.target.value; paint(); });
      if (state.period === 'Custom dates') ['from', 'to'].forEach((key) => { U.field(bar, key === 'from' ? 'From' : 'To', 'input', { type: 'date', value: state[key] }).onchange = (e) => { state[key] = e.target.value; paint(); }; });
    }
    if (report.month) U.field(bar, 'Month', 'input', { type: 'month', value: state.variant[id] || iso(new Date()).slice(0, 7) }).onchange = (e) => { state.variant[id] = e.target.value; paint(); };
    if (report.person !== false) U.select(bar, 'Person', [['', 'All people'], ...[...new Set([...D.profiles.map((p) => p.user_id), ...D.txns.map((t) => t.user_id)])].map((uid) => [uid, who(uid)])], state.person, (e) => { state.person = e.target.value; paint(); });
    const variant = report.variants && (state.variant[id] || report.variants[0][0]);
    if (report.variants) U.tabs(bar, report.variants, variant, (key) => { state.variant[id] = key; paint(); });

    const body = el('div', 'Loading…', panel);
    try {
      await Promise.all((report.needs || []).filter((n) => !extra[n]).map(async (n) => { extra[n] = await SOURCES[n](); }));
    } catch (error) {
      if (mineTurn === turn) body.textContent = `Could not load this report: ${error.message || error}`;
      return;
    }
    if (mineTurn !== turn) return;
    body.textContent = '';
    const out = report.build(variant);
    U.tiles(body, out.tiles);
    if (out.before) out.before(body);
    if (out.bars) U.bars(body, out.bars);
    U.table(body, out);
    if (out.onRow && out.rows.length) el('p', out.note || 'Tap a row to see what is behind it.', body, 'adm-muted');
    const range = span(state.period);
    const when = report.period === false ? (report.month ? state.variant[id] || iso(new Date()).slice(0, 7) : iso(new Date())) : `${range.from || 'start'} to ${range.to || 'today'}`;
    window.woflExportButtons(el('div', null, head, 'adm-export'), () => ({
      title: [report.name, when, state.person && who(state.person)].filter(Boolean).join(' · '),
      name: `wofl-${report.name.toLowerCase().replace(/ /g, '-')}-${when.replace(/ /g, '-')}`,
      head: out.head, rows: out.rows, total: out.total, counts: out.counts
    }), !out.rows.length);
  }

  window.addEventListener('wofl-admin-data', (event) => { D = event.detail; extra = {}; if (!panel) frame(); paint(); });
  window.addEventListener('wofl-admin-error', (event) => { if (!D) root.textContent = `Could not load report data: ${event.detail}`; });
})();
