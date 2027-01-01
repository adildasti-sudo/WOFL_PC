const test = require('node:test'), assert = require('node:assert');
const books = require('../assets/www/desk/books.js');
const data = {
  setup: { opening: { prepayments: 500 }, accounts: [{ name: 'A', opening: 1000 }], channels: [{ name: 'CARD', rate: 0.1 }], suppliers: [{ name: 'S', category: 'Utilities' }] },
  sales: [{ day: '2026-10-02', branch: 'X', amounts: { CARD: 200 } }],
  bills: [{ day: '2026-10-03', invoice_no: 'I1', supplier: 'S', amount: 50 }],
  cheques: [{ day: '2026-10-01', cheque_no: 'C1', amount: 310, status: 'Pending', expense_from: '2026-10-01', expense_to: '2026-10-31' }],
  bank: [{ day: '2026-10-04', type: 'Card settlement', category: 'CARD', money_in: 90 }, { day: '2026-10-05', type: 'Supplier payment', ref: 'I1', money_out: 20 },
    { day: '2026-10-06', type: 'Cheque cleared', ref: 'C1', money_out: 310 }, { day: '2026-10-07', type: 'Other receipt (funding / refund)', money_in: 40 }],
};
test('balance sheet balances and rent is spread by day', () => {
  const t = books(data, '2026-10-10');
  assert.ok(Math.abs(t.totalAssets - t.totalFunds) < 0.001);
  assert.equal(t.costs['Rent & Lease'], 100);
  assert.equal(t.costs.Utilities, 50);
  assert.equal(t.payables, 30);
  assert.equal(t.receivables, 90);
});
test('forecast uses dated cheques and the unused budget', () => {
  const d = { ...data, bank: [], bills: [], sales: [], cheques: [{ day: '2026-11-05', amount: 300, status: 'Pending' }] };
  const [first, second] = books.forecast(d, [{ day: '2026-10-01', line: 'Sales', amount: 100 }, { day: '2026-11-01', line: 'Utilities', amount: 50 }], '2026-10-10');
  assert.equal(first.closing, 1100);
  assert.equal(second.closing, 750);
});

const base = { setup: { accounts: [{ name: 'A', opening: 100000 }], channels: [], suppliers: [{ name: 'S', category: 'Food' }] }, sales: [], bank: [], bills: [], cheques: [] };
const run = o => books({ ...base, ...o }, '2026-10-31');
const balanced = t => assert.ok(Math.abs(t.totalAssets - t.totalFunds) < 0.001);
const bill = { day: '2026-10-02', invoice_no: '100', supplier: 'S', amount: 10000 };
const pay = x => ({ day: '2026-10-06', money_out: 10000, ...x });
test('a bill is costed once however it is paid', () => {
  for (const o of [{ cheques: [{ day: '2026-10-05', cheque_no: '7', amount: 10000, status: 'Pending', bill_refs: '100' }], bank: [pay({ type: 'Cheque cleared', ref: '7' })] },
    { bank: [pay({ type: 'Supplier payment', payee: 's' })] }]) {
    const t = run({ bills: [bill], ...o }); balanced(t);
    assert.deepEqual([t.costTotal, t.payables], [10000, 0]);
  }
});
test('cheque number never matches an invoice number', () => {
  const t = run({ bills: [bill], cheques: [{ day: '2026-10-05', cheque_no: '100', amount: 10000, status: 'Pending' }], bank: [pay({ type: 'Cheque cleared', ref: '100' })] });
  assert.equal(t.billsDue, 10000);
});
test('returned cheques, loans and old settlements', () => {
  const c = { day: '2026-10-01', amount: 60000, status: 'Pending' };
  assert.equal(run({ cheques: [{ ...c, status: 'Returned' }, c] }).costTotal, 60000);
  const loan = run({ bank: [pay({ type: 'Loan repayment' })] }); balanced(loan); assert.equal(loan.costTotal, 0);
  const t = run({ setup: { ...base.setup, opening: { receivables: 30000 } }, bank: [{ day: '2026-10-02', type: 'Card settlement', money_in: 30000 }] });
  balanced(t); assert.equal(t.receivables, 0);
});
test('forecast counts a due cheque once', () => {
  const [m] = books.forecast({ ...base, cheques: [{ day: '2026-10-20', amount: 60000, status: 'Pending' }] }, [{ day: '2026-10-01', line: 'Sales', amount: 0 }], '2026-10-25');
  assert.equal(m.closing, 40000);
});

test('live cash: lapsed stays out, late cheques stay out, instalments share a reference', () => {
  const p = (id, day, amount) => ({ id, day, amount, kind: 'out', status: 'Scheduled', ref: 'X' });
  const r = books.monthly({ ...base, bank: [{ day: '2026-10-03', type: 'Supplier payment', ref: 'X', money_out: 100 }], cheques: [{ day: '2026-10-02', amount: 500, status: 'Pending' }] },
    [p(1, '2026-10-02', 100), p(2, '2026-10-05', 300), p(3, '2026-10-20', 200)], [], '2026-10', '2026-10-10');
  assert.deepEqual(r.lapsed.map(x => [x.id, x.left]), [[2, 300]]);
  assert.equal(r.live.closing, 100000 - 100 - 200);
});

test('a hand-matched bank entry pays only its own planned entry', () => {
  const a = { id: 1, day: '2026-10-02', amount: 100, kind: 'out' }, b = { id: 2, day: '2026-10-03', amount: 100, kind: 'out' };
  const left = books.remaining([a, b], [{ money_out: 100, plan_id: 2 }], p => 'P' + p.id);
  assert.deepEqual([left.get(a), left.get(b)], [100, 0]);
});

const month = (o, plan) => books.monthly({ ...base, setup: { accounts: [{ name: 'A', opening: 1000 }], channels: [] }, ...o }, plan || [], [{ day: '2026-12-01', line: 'Sales', amount: 3100 }], '2026-12', '2026-12-26');
test('today is bank only, expected figures start tomorrow', () => {
  const d = month({ bank: [{ day: '2026-12-26', type: 'Card settlement', money_in: 1 }] }).days;
  assert.deepEqual([d[25].expSales, d[25].live, d[26].expSales], [0, 1001, 100]);
});
test('future months keep a separate forecast balance', () => {
  const budget = [{ day: '2026-12-01', line: 'Sales', amount: 3100 }];
  const r = books.monthly({ ...base, setup: { accounts: [{ name: 'A', opening: 1000 }], channels: [] } }, [], budget, '2027-01', '2026-12-26');
  assert.deepEqual([Math.round(r.forecast.opening), Math.round(r.live.opening)], [4100, 1500]);
});
test('a late receipt is listed until matched money arrives', () => {
  const plan = [{ id: 2, day: '2026-12-01', kind: 'in', status: 'Scheduled', amount: 900 }];
  assert.deepEqual(month({}, plan).overdue.map(p => p.left), [900]);
  assert.deepEqual(month({ bank: [{ day: '2026-12-03', type: 'Other receipt', money_in: 900, plan_id: 2 }] }, plan).overdue, []);
});
test('a cheque and a scheduled payment for one invoice are deducted once', () => {
  const plan = [{ id: 1, day: '2026-12-28', kind: 'out', status: 'Scheduled', amount: 500, ref: 'I1' }];
  const cheques = [{ day: '2026-12-28', status: 'Pending', amount: 500, bill_refs: 'I1' }];
  const day = month({ cheques }, plan).days[27];
  assert.deepEqual([day.sched, day.dueSched, day.dueChq], [0, 0, 500]);
});

test('account types decide the report line, and the balance sheet still balances', () => {
  const types = { Kit: 'Fixed Asset', Stock: 'Other Current Asset', Tips: 'Other Current Liability', Draws: 'Equity', Extra: 'Income', Food: 'Cost of Goods Sold' };
  const account_info = Object.fromEntries(Object.entries(types).map(([k, type]) => [k, { type }]));
  const line = (category, money_out, money_in) => ({ day: '2026-10-05', type: 'Other payment', category, money_out, money_in });
  const t = run({ setup: { ...base.setup, account_info, suppliers: [{ name: 'S', category: 'Kit' }] }, bills: [bill],
    bank: [pay({ type: 'Supplier payment', ref: '100' }), line('Stock', 50), line('Tips', 30), line('Draws', 20), line('Extra', 0, 70), line('Food', 5), line('Stock', 0, 10)] });
  balanced(t);
  assert.deepEqual([t.assets, t.holdings, t.liabilities, t.equity, t.incomeTotal, t.costTotal], [10000, 40, -30, -20, 70, 5]);
  assert.equal(t.receipts + t.otherReceipts - t.paid - t.tax - t.capexPaid + t.funding + t.transfers - t.other - t.moved, t.cash - 100000);
});

test('rows pasted from Excel become bank entries', () => {
  const opts = { accounts: ['A'], account: 'A', type: '', sites: ['X'], categories: ['Utilities'], codes: { Utilities: '600' },
    types: [{ name: 'Supplier payment', dir: 'Out' }, { name: 'Other', dir: 'Either' }] };
  const [a, b] = books.pasted('05/12/2026\tsupplier payment\tdu\tI1\t\t1,250.50\t600 Utilities\tx\n31/02/2026\tOther\t\t\t10\t10', opts);
  assert.deepEqual(a.errors, []);
  assert.equal(a.row.day, '2026-12-05');
  assert.equal(a.row.money_out, 1250.5);
  assert.equal(a.row.category, 'Utilities');
  assert.equal(a.row.site, 'X');
  assert.equal(b.errors.length, 2);
  const [c] = books.pasted('Date\tDescription\tDebit\tCredit\n5-Dec-26\tFee\t-\t20.00', { ...opts, type: 'Other' });
  assert.deepEqual([c.errors, c.row.money_in, c.row.payee], [[], 20, 'Fee']);
});

test('a settlement takes its channel from the payee', () => {
  const [a] = books.pasted('24/12/2026\tCard settlement\tCARD\t\t201.21', { accounts: ['A'], account: 'A', type: '', sites: [], categories: ['CARD'], channels: ['CARD'], types: [{ name: 'Card settlement', dir: 'In' }] });
  assert.deepEqual([a.errors, a.row.category, a.row.money_in], [[], 'CARD', 201.21]);
});

test('suggests each bank line once, sure only for one clear match', () => {
  const items = [{ id: 1, payee: 'Rent', day: '2026-12-10', left: 5000 }, { id: 2, payee: 'DEWA', day: '2026-12-12', left: 300 }, { id: 3, payee: 'Nobody', day: '2026-12-01', left: 77 }];
  const lines = [{ day: '2026-12-11', payee: 'Rent December', money_out: 5000 }, { day: '2026-12-13', payee: 'DEWA', money_out: 297 }, { day: '2026-12-02', payee: 'Other', money_out: 90 }];
  const out = books.suggest(items, lines);
  require('node:assert').deepStrictEqual([out.get(1).line, out.get(1).sure, out.get(2).line, out.get(2).sure, out.has(3)], [lines[0], true, lines[1], false, false]);
  const twice = books.suggest([items[0]], [lines[0], { ...lines[0], day: '2026-12-09' }]);
  require('node:assert').strictEqual(twice.get(1).sure, false);
});

test('parts and combined payments add up exactly', () => {
  const assert = require('node:assert');
  const parts = books.suggestGroups([{ id: 1, payee: 'Rent', day: '2026-12-10', left: 5000 }], [{ day: '2026-12-09', payee: 'Rent', money_out: 3000 }, { day: '2026-12-15', payee: 'Rent', money_out: 2000 }]);
  assert.deepStrictEqual([parts.length, parts[0].lines.length, parts[0].items.length], [1, 2, 1]);
  const items = [{ id: 1, payee: 'DEWA', day: '2026-12-01', left: 100.1, amount: 100.1, kind: 'out' }, { id: 2, payee: 'DEWA', day: '2026-12-05', left: 200.2, amount: 200.2, kind: 'out' }];
  const together = books.suggestGroups(items, [{ day: '2026-12-06', payee: 'DEWA', money_out: 300.3 }]);
  assert.deepStrictEqual([together.length, together[0].items.length], [1, 2]);
  // one line naming both entries pays both; a short one leaves the second part-paid
  const left = paid => [...books.remaining(items, [{ money_out: paid, ref: 'P1, P2' }], p => p.ref || 'P' + p.id).values()];
  assert.deepStrictEqual(left(300.3), [0, 0]);
  assert.deepStrictEqual(left(150), [0, 150.3]);
});

test('suggested days make up the deposit, oldest first', () => {
  assert.deepEqual(books.depositDays([100, 200, 300], 300), [0, 1]);
  assert.deepEqual(books.depositDays([100, 500, 200], 300), [0, 2]);
  assert.deepEqual(books.depositDays([100.25, 200], 300, 5), [0, 1]);
});

test('a bill with account lines posts each line to its account', () => {
  const t = run({ bills: [{ ...bill, amount: 1000, account_lines: [{ account: 'Utilities', amount: 200, vat_rate: 5 }] }] });
  assert.equal(t.costs.Utilities, 210);
  assert.equal(t.costs.Food, 790);
  balanced(t);
});

test('plan settings produce the budget: branch split and Expo rules', () => {
  const months = ['2026-10', '2026-11'], line = (name, role, value, extra) => ({ name, role, method: 'Same every month', values: [value, value], ...extra });
  const a = { months, branches: ['E', 'M', 'D', 'X'], headOffice: 'HO', commission: { M: 0.1, X: 0.2 },
    lines: [line('M sales', 'sales', 0, { branch: 'M', method: 'Monthly', values: [800, 1000] }), line('X sales', 'sales', 0, { branch: 'X', method: 'Monthly', values: [200, 0] }),
      line('Insurance', 'cost', 100), line('Payroll', 'cost', 100), line('Stock', 'cost', 0, { method: '% of sales', rate: 0.5 })],
    split: { Payroll: { basis: 'fixed', pct: { M: 0.6, X: 0.4 } }, Insurance: { basis: 'sales', pct: {} }, Stock: { basis: 'sales', pct: {} } },
    lists: {}, expo: { mode: 'Revenue months', start: '2026-10', tenure: 6, rules: { Insurance: { treatment: 'Monthly while running' }, Payroll: { treatment: 'Monthly while running' } } },
    funding: { capex: [5, 0], owner: [0, 7], loanRepay: [3, 0] } };
  const got = books.budget(a), at = (m, l) => got.find(r => r.day.startsWith(m) && r.line === l).amount;
  // Expo trading: insurance keeps only the other branches' sales share; payroll adds Expo's fixed share
  assert.deepEqual([at('2026-10', 'Sales'), at('2026-10', 'Commission'), at('2026-10', 'Insurance'), at('2026-10', 'Payroll'), at('2026-10', 'Stock')], [1000, 120, 80, 100, 500]);
  // Expo closed: its share of payroll is not charged
  assert.deepEqual([at('2026-11', 'Insurance'), at('2026-11', 'Payroll'), at('2026-11', 'Stock'), at('2026-11', 'Owner funding'), at('2026-10', 'Loans (net in)')], [100, 60, 500, 7, -3]);
});

const report = (total, rows) => [['Transaction Report'], ['Location: Mudon (4)'], ['TOTAL REVENUE', total], ['TOTAL TRANSACTIONS', String(rows.length)], [],
  ['Transaction #', 'Date & Time', 'Payment Method', 'Subtotal', 'Discount', 'Tax', 'Total Amount', 'Amount Paid', 'Status', 'Cashier'], ...rows];
const line = (no, total, status = 'PAID') => [no, '26 Dec 2026 00:16', 'CARD', total, 'AED 0.00', 'AED 0.00', total, total, status, 'A'];
test('POS transaction report is read line by line and checked against its own total', () => {
  const r = books.salesReport(report('AED 1,033.55', [line('T1', 'AED 1,000.00'), line('T2', 'AED 33.55')]));
  assert.deepEqual([r.location, r.total, r.txns[0].day, r.txns[0].time], ['Mudon (4)', 1033.55, '2026-12-26', '00:16']);
  assert.throws(() => books.salesReport(report('AED 50.00', [line('T1', 'AED 40.00')])), /report says/);
  assert.equal(books.salesReport(report('AED 40.00', [line('T1', 'AED 40.00'), line('T2', 'AED 9.00', 'VOID')])).total, 40);
  assert.equal(books.matchName('WOFL DHM (1)', ['DHM', 'Mudon'], true), 'DHM');
  assert.equal(books.matchName('CAREEM_DINE_OUT', ['CAREEM']), '');
});
test('5% VAT is taken out of a VAT inclusive amount', () => {
  assert.deepEqual([105, 20916.15, 0].map(books.vatPart), [5, 996.01, 0]);
});

test('Talabat orders match POS sales one to one', () => {
  const rows = [['Restaurant name', 'Order ID', 'Order status', 'Order received at', 'Subtotal', 'Commission', 'Estimated earnings'],
    ['Wofl', '1', 'Delivered', '2026-12-01 10:00', '49.00', '12.25', '30.00'], ['Wofl', '2', 'Delivered', '2026-12-01 12:00', '49.00', '0.00', '0.00']];
  const orders = books.talabatReport(rows).map(o => ({ ...o, branch: 'M' }));
  const sale = { branch: 'M', day: '2026-12-01', time: '12:05', total: 49, status: 'PAID', channel: 'TALABAT' };
  const { found } = books.matchOrders(orders, [sale], 'TALABAT');
  assert.equal(found.size, 1);
  assert.equal(found.get(orders[1]), sale);
  assert.equal(orders[1].pending, true);
});

test('Careem report: Dubai time, commission with VAT, paid cancellations count', () => {
  const rows = [['REFERENCE_ID', 'TRANSACTION_DATE', 'FOOD_GROSS_BASKET_AMOUNT', 'TOTAL_PAYOUT_AMOUNT', 'BILLING_PLATFORM_FEE', 'BILLING_PLATFORM_FEE_TAX', 'MERCHANT_AREA', 'STATUS'],
    ['1', '2026-12-01 21:30:00.0', '105', '70', '-22', '-1.1', 'Mudon', 'Cancelled by others']];
  const [o] = books.careemReport(rows);
  assert.deepEqual([o.day, o.time, o.commission, o.cancelled, o.paidCancel], ['2026-12-02', '01:30', 23.1, false, true]);
});

test('orders just after midnight match the previous till day', () => {
  const orders = [{ branch: 'M', day: '2026-12-19', time: '00:50', subtotal: 78 }, { branch: 'M', day: '2026-12-21', time: '00:17', subtotal: 156 }];
  const sale = (day, time, total, txn_no) => ({ branch: 'M', day, time, total, txn_no, status: 'PAID', channel: 'CAREEM' });
  const sales = [sale('2026-12-18', '00:01', 78, 'TXN-20261219-0001'), sale('2026-12-20', '23:28', 156, 'TXN-20261220-0125')];
  const { found } = books.matchOrders(orders, sales, 'CAREEM');
  assert.deepEqual(orders.map(o => found.get(o)), sales);
});

test('Noon report: fees with VAT, matched by day and amount to Noon sales only', () => {
  const rows = [['outlet_name', 'order_nr', 'order_date', 'order_status', 'item_value', 'fees_inc_vat', 'net_payable'], ['mudon', 'A1', '2026-12-02', 'delivered', '43.0', '-12.19', '30.81']];
  const orders = books.noonReport(rows).map(o => ({ ...o, branch: 'M' }));
  assert.deepEqual([orders[0].subtotal, orders[0].commission, orders[0].net], [43, 12.19, 30.81]);
  const sale = (channel, day) => ({ branch: 'M', day, time: '13:00', total: 43, txn_no: 'T', status: 'PAID', channel });
  const noon = sale('NOON', '2026-12-02');
  assert.equal(books.matchOrders(orders, [sale('CARD', '2026-12-02'), noon], 'NOON').found.get(orders[0]), noon);
  assert.equal(books.matchOrders(orders, [sale('CARD', '2026-12-02'), sale('NOON', '2026-12-03')], 'NOON').found.size, 0);
});

test('Deliveroo report: commission includes VAT', () => {
  const [o] = books.deliverooReport([['Restaurant name', 'Order number', 'Order status', 'Date submitted', 'Time submitted', 'Subtotal', 'Deliveroo commission', 'VAT on Deliveroo commission'],
    ['M', '6291', 'Completed', '2026-12-07', '16:49:05', '78', '23.4', '1.17']]);
  assert.deepStrictEqual([o.time, o.commission, o.net, o.cancelled], ['16:49', 24.57, 53.43, false]);
});

test('card report: total lines skipped, VAT added to commission', () => {
  const rows = [[' Terminal', ' Txn Date', 'Voucher Nbr / RRN', 'Card Type', 'Bill Amount', 'Comm Amount', 'VAT  Amount', ' Net Amount'],
    ['00283358', '22/12/2026', '=CONCATENATE("0022", " ")', 'VISA', '16.00', '.37', '.02', '15.61'], ['', 'Total', '', '', '=SUBTOTAL(9,k2:k2)', '', '', '']];
  const orders = books.cardReport(rows);
  assert.deepStrictEqual([orders.length, orders[0].id, orders[0].day, orders[0].commission], [1, '0022', '2026-12-22', 0.39]);
});

test('card report: a foreign-currency card counts at the AED bill amount', () => {
  const [o] = books.cardReport([['Terminal', 'Txn Date', 'Voucher Nbr / RRN', 'Card Type', 'Txn Ccy', 'Txn Amount', 'Bill CCy', 'Bill Amount', 'Comm Amount', 'VAT Amount', 'Net Amount'],
    ['00283358', '30/12/2026', '1', 'VISA', 'INR', '961.92', 'AED', '35.00', '1.17', '.06', '33.77']]);
  assert.deepStrictEqual([o.subtotal, o.commission, o.net], [35, 1.23, 33.77]);
});

test('card report: branch goes by terminal, sales after midnight stay with their batch', () => {
  const head = ['Terminal', 'Txn Date', 'Voucher Nbr / RRN', 'Card Type', 'Bill Amount', 'Comm Amount', 'VAT Amount', 'Net Amount'];
  const row = (terminal, date, id) => [terminal, date, id, 'VISA', '10', '0', '0', '10'];
  const orders = books.cardReport([head, ...Array.from({ length: 11 }, (_, i) => row('00283358', '25/12/2026', String(i))), row('00287837', '26/12/2026', 'late')]);
  assert.deepStrictEqual([orders[0].restaurant, orders[11].restaurant, orders[11].day], ['Terminal 283358', 'Terminal 287837', '2026-12-25']);
  const assumptions = { ref: [{ title: 'Card terminal and machine IDs', rows: [['Card', 'Mudon', 283358, 'X', 'Yes']] }] };
  assert.deepStrictEqual([books.terminalBranch(assumptions, 'Terminal 283358'), books.terminalBranch(assumptions, 'Terminal 1'), books.terminalBranch(undefined, 'Terminal 1')], ['Mudon', '', '']);
});

test('matching export: totals for matched, not found and POS only', () => {
  const order = (id, subtotal) => ({ id, subtotal, day: '2026-12-25', time: '', branch: 'Expo' });
  const a = order('a', 10), b = order('b', 20.5);
  const r = books.matchReport('Card', [a, b], new Map([[a, { txn_no: 'T1', time: '10:00', channel: 'CARD', total: '10', day: '2026-12-25' }]]),
    [[b, 'No POS sale with this amount']], [{ day: '2026-12-25', branch: 'Expo', time: '11:00', txn_no: 'T2', total: '5' }], d => d);
  assert.deepStrictEqual(r.rows, [['2026-12-25', 'Expo', 1, 10, 1, 20.5, 1, 5, 15.5, 'Check']]);
  assert.deepStrictEqual(r.total, ['Total', '', 1, 10, 1, 20.5, 1, 5, 15.5, '']);
  assert.deepStrictEqual(r.sheets.map(s => s.total[0] === 'Total' && s.rows.length), [1, 1, 1]);
  assert.deepStrictEqual(r.sheets[0].total, ['Total', '', '', '', 10, '', '', '', 10, 0]);
});

test('card: a split bill and one charge for several sales are matched', () => {
  const charge = (id, subtotal) => ({ id, branch: 'A', day: '2026-12-28', time: '', subtotal, less: 0, cancelled: false });
  const sale = (txn_no, total, time) => ({ txn_no, branch: 'A', day: '2026-12-28', time, total, channel: 'CARD', status: 'PAID' });
  const orders = [charge('1', 89.25), charge('2', 89.25), charge('3', 197), charge('4', 20)];
  const sales = [sale('s1', 178.5, '14:30'), sale('s2', 170, '18:15'), sale('s3', 27, '20:04'), sale('s4', 5, '18:10'), sale('s5', 9, '18:10'), sale('s6', 6, '22:49')];
  const { found, used } = books.matchOrders(orders, sales, 'CARD');
  assert.equal(found.size, 4);
  assert.equal(used.size, 6);
  assert.equal(found.get(orders[0]).total, 89.25);
  assert.equal(found.get(orders[2]).txn_no, 's2 + s3');
  assert.equal(found.get(orders[3]).txn_no, 's4 + s5 + s6');
});

test('card: amounts that do not add up stay unmatched, and other channels are not combined', () => {
  const order = { id: '1', branch: 'A', day: '2026-12-28', time: '', subtotal: 30, less: 0, cancelled: false };
  const sale = (total, channel) => ({ txn_no: String(total), branch: 'A', day: '2026-12-28', time: '10:00', total, channel, status: 'PAID' });
  assert.equal(books.matchOrders([order], [sale(10, 'CARD'), sale(19, 'CARD')], 'CARD').found.size, 0);
  assert.equal(books.matchOrders([order], [sale(10, 'CAREEM'), sale(20, 'CAREEM')], 'CAREEM').found.size, 0);
});

test('card: swapping equal amounts leaves no sale uncounted', () => {
  const charge = (id, subtotal) => ({ id, branch: 'A', day: '2026-12-28', time: '', subtotal, less: 0, cancelled: false });
  const sale = (txn_no, total, time) => ({ txn_no, branch: 'A', day: '2026-12-28', time, total, channel: 'CARD', status: 'PAID' });
  const orders = [charge('1', 9), charge('2', 15)], sales = [sale('far', 9, '18:10'), sale('near', 9, '13:00'), sale('six', 6, '18:11')];
  const { found, used } = books.matchOrders(orders, sales, 'CARD');
  assert.equal(found.get(orders[1]).txn_no, 'far + six');
  assert.equal(found.get(orders[0]).txn_no, 'near');
  assert.equal(used.size, 3);
});

test('split and combined matches wait for a decision, and a rejected one is taken out', () => {
  const x = { txn_no: 'T1', branch: 'B' }, a = { txn_no: 'T2', branch: 'B' }, b = { txn_no: 'T3', branch: 'B' };
  const o1 = { id: 1 }, o2 = { id: 2 }, o3 = { id: 3 };
  const make = () => ({ found: new Map([[o1, { ...x, note: 'split' }], [o2, { ...x, note: 'split' }], [o3, { txn_no: 'T2 + T3', branch: 'B', note: 'combined' }]]), used: new Set([x, a, b]) });
  const open = make(), first = books.reviewMatches(open.found, open.used);
  assert.deepEqual(first.map(g => [g.orders.length, g.answer]), [[2, undefined], [1, undefined]]);
  const no = make();
  books.reviewMatches(no.found, no.used, { 'B|T1': true, 'B|T2 + T3': false });
  assert.deepEqual([...no.found.keys()], [o1, o2]);
  assert.deepEqual([...no.used], [x]);
});

test('card matching: split swipes and near amounts', () => {
  const s = (id, subtotal, branch = 'Mudon') => ({ id, subtotal, day: '2026-12-10', time: '', branch });
  const x = (txn_no, total) => ({ txn_no, total, day: '2026-12-10', branch: 'Mudon' });
  const swipes = [s('100', 31.45), s('101', 31.45), s('102', 31.45), s('200', 101.8), s('300', 31.45, 'Expo')];
  const [g, ...more] = books.splitSwipes(swipes, [x('T1', '94.35'), x('T2', '101.7')]);
  assert.deepStrictEqual([g.x.txn_no, g.orders.map(o => o.id), more.length], ['T1', ['100', '101', '102'], 0]);
  assert.strictEqual(books.nearAmounts([swipes[3]], [x('T2', '101.7')]).get(swipes[3]).txn_no, 'T2');
  const r = books.matchReport('Card', swipes.slice(0, 3), new Map(), [], [], d => d, [g]);
  assert.deepStrictEqual(r.rows, [['2026-12-10', 'Mudon', 3, 94.35, 0, 0, 0, 0, 0, 'All matched']]);
});

test('a cash and card bill is split, and saved transactions are recognised', () => {
  const t = { txn_no: 'T1', subtotal: 39, discount: 0, tax: 0, total: 39, paid: 39, status: 'PAID' };
  const parts = books.splitBill(t, 4, 'CARD', 'CASH');
  assert.deepEqual(parts.map(p => [p.txn_no, p.channel, p.total]), [['T1', 'CARD', 35], ['T1 (cash)', 'CASH', 4]]);
  assert.deepEqual(books.splitBill(t, 0, 'CARD', 'CASH').map(p => p.channel), ['CARD']);
  assert.deepEqual(books.splitBill(t, 39, 'CARD', 'CASH').map(p => p.channel), ['CASH']);
  assert.equal(books.sameTxns(parts, parts.map(p => ({ ...p, total: p.total.toFixed(2) }))), true);
  assert.equal(books.sameTxns(parts, [t]), false);
});

test('petty cash expenses are the cost, and the bank money repays them once', () => {
  const d = { petty: [{ day: '2026-10-03', amount: 300, account: 'Fuel' }, { day: '2026-09-28', amount: 999, account: 'Fuel' }],
    bank: [{ day: '2026-10-05', type: 'Expense', category: 'Petty Cash & Misc', money_out: 200 }] };
  const t = run(d);
  assert.equal(t.costs.Fuel, 300);
  assert.equal(t.costs['Petty Cash & Misc'], undefined);
  assert.equal(t.profit, -300);
  assert.equal(t.pettyDue, 100);
  assert.equal(t.cash, 99800);
  assert.equal(t.paid, 200);
  balanced(t);
  // without petty cash data the bank money stays the cost
  const old = run({ bank: d.bank });
  assert.equal(old.costs['Petty Cash & Misc'], 200);
  assert.equal(old.pettyDue, 0);
  balanced(old);
});
test('petty cash returned to the bank, older bank money and other costs', () => {
  const t = run({ petty: [], bank: [{ day: '2026-10-05', type: 'Expense', category: 'CASH', money_out: 500 },
    { day: '2026-10-06', type: 'Petty cash return', category: 'CASH', money_in: 50 }, { day: '2026-10-07', type: 'Expense', money_out: 40 }] });
  assert.equal(t.pettyDue, -450);
  assert.equal(t.costTotal, 40);
  balanced(t);
});
test('a petty category finds its account', () => {
  const list = ['Fuel', 'Utilities'];
  assert.equal(books.pettyAccount({}, 'Drivers', 'Fuel', list), 'Fuel');
  assert.equal(books.pettyAccount({ Drivers: 'Utilities' }, 'Drivers', 'Fuel', list), 'Utilities');
  assert.equal(books.pettyAccount({ Drivers: 'Utilities', 'Drivers / Fuel': 'Fuel' }, 'Drivers', 'Fuel', list), 'Fuel');
  assert.equal(books.pettyAccount(undefined, 'PRO', '', list), 'Petty cash: PRO');
});

test('card: leftovers with the same total are grouped by branch and day', () => {
  const o = (id, subtotal, branch = 'A') => ({ id, branch, day: '2026-12-30', subtotal });
  const s = (txn_no, total, branch = 'A') => ({ txn_no, branch, day: '2026-12-30', total });
  const [g, ...rest] = books.groupLeftovers([o('1', 64), o('2', 30), o('3', 32), o('4', 20), o('5', 10, 'B')], [s('t1', 104), s('t2', 42), s('t3', 11, 'B')]);
  assert.equal(rest.length, 0);
  assert.deepStrictEqual([g.orders.length, g.sales.length, g.x.total, g.x.txn_no], [4, 2, 146, 't1 + t2']);
});

test('bill VAT: from lines, then from the rate, else not recorded', () => {
  assert.equal(books.billVat({ amount: 210, lines: [{ vat: 5 }], account_lines: [{ vat: 5 }] }), 10);
  assert.equal(books.billVat({ amount: 105, vat_rate: 5 }), 5);
  assert.equal(books.billVat({ amount: 105, vat_rate: 0 }), null);
});

test('statements without VAT: profit drops by output less input VAT and the balance sheet still balances', () => {
  const data = { exVat: true, setup: { accounts: [], channels: [], suppliers: [{ name: 'S', category: 'Food' }], opening: { start: '2026-12-01' } },
    sales: [{ day: '2026-12-02', branch: 'A', amounts: { CASH: 105 } }], cheques: [], statements: [],
    bills: [{ day: '2026-12-03', invoice_no: '1', supplier: 'S', amount: 21, vat_rate: 5 }],
    bank: [{ id: 1, day: '2026-12-04', type: 'Other', category: 'Utilities', money_out: 50, account: 'B' }] };
  const t = books(data, '2026-12-31'), c = v => Math.round(v * 100) / 100;
  assert.deepStrictEqual([c(t.revenue), c(t.costs.Food), c(t.vat), c(t.profit), t.unbilled.length], [100, 20, 4, 30, 1]);
  assert.equal(c(t.totalAssets), c(t.totalFunds));
});
