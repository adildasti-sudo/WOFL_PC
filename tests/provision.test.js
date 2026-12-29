const test = require('node:test'), assert = require('node:assert');
const provision = require('../assets/www/desk/provision.js'), ledger = require('../assets/www/desk/leave.js'), books = require('../assets/www/desk/books.js');

const staff = [{ employee_code: 'E1', employee_name: 'A', active: true, join_date: '2024-01-01', basic: 3000, housing: 1000, transport: 500, ticket_amount: 1200 }];

test('a month earns a twelfth of basic plus accommodation and of the ticket', () => {
  const m = provision.monthly(staff, '2026-12');
  assert.deepEqual([m.leave, m.ticket], [333.33, 100]);
});
test('the opening figure is the leave days already owed', () => {
  const records = [{ employee_code: 'E1', kind: 'Leave salary', year_no: 2, due_date: '2026-01-01', status: 'Pending' }];
  const o = provision.opening(staff, records, ledger, '2026-12');
  assert.equal(o.leave, 7333.33);
});
test('the books stay balanced through opening, monthly provision and payment', () => {
  const data = { setup: { accounts: [{ name: 'A', opening: 100000 }], channels: [], suppliers: [],
    provisions: { opening: { day: '2026-10-01', leave: 4000, ticket: 500 }, months: [{ day: '2026-10-31', month: '2026-10', leave: 333.33, ticket: 100 }],
      paid: [{ day: '2026-11-05', name: 'A', leave: 4000, ticket: 500 }] } },
    sales: [], bills: [], cheques: [], bank: [{ day: '2026-11-05', type: 'Payroll / WPS', category: 'Payroll & Staff', money_out: 4500 }] };
  const oct = books(data, '2026-10-31'), nov = books(data, '2026-11-30');
  for (const t of [oct, nov]) assert.ok(Math.abs(t.totalAssets - t.totalFunds) < 0.001);
  assert.equal(oct.costs['Leave salary expense'], 333.33);
  assert.equal(Math.round(oct.liabilities * 100), 493333);
  assert.equal(Math.round(nov.liabilities * 100), 43333);
  // the payment came out of the provision, so it is not a salary cost a second time
  assert.equal(nov.costs['Payroll & Staff'], 0);
});
