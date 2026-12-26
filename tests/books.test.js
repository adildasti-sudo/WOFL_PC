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

test('live cash: lapsed stays out, cheques never lapse, instalments share a reference', () => {
  const p = (id, day, amount) => ({ id, day, amount, kind: 'out', status: 'Scheduled', ref: 'X' });
  const r = books.monthly({ ...base, bank: [{ day: '2026-10-03', type: 'Supplier payment', ref: 'X', money_out: 100 }], cheques: [{ day: '2026-10-02', amount: 500, status: 'Pending' }] },
    [p(1, '2026-10-02', 100), p(2, '2026-10-05', 300), p(3, '2026-10-20', 200)], [], '2026-10', '2026-10-10');
  assert.deepEqual(r.lapsed.map(x => [x.id, x.left]), [[2, 300]]);
  assert.equal(r.live.closing, 100000 - 100 - 500 - 200);
});

test('a hand-matched bank entry pays only its own planned entry', () => {
  const a = { id: 1, day: '2026-10-02', amount: 100, kind: 'out' }, b = { id: 2, day: '2026-10-03', amount: 100, kind: 'out' };
  const left = books.remaining([a, b], [{ money_out: 100, plan_id: 2 }], p => 'P' + p.id);
  assert.deepEqual([left.get(a), left.get(b)], [100, 0]);
});
