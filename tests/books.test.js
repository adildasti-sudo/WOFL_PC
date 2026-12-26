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
