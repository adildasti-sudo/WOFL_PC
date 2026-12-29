const test = require('node:test'), assert = require('node:assert');
const ledger = require('../assets/www/desk/leave.js');
const rec = (due_date, status, year_no) => ({ employee_code: 'X', kind: 'Leave salary', due_date, status, year_no });
test('unpaid year plus 2.5 a month', () => assert.equal(ledger([rec('2026-06-24', 'Pending', 10)], null, '2026-12-29').balance, 45));
test('part paid running year and paid in advance', () => {
  assert.equal(ledger([rec('2027-02-20', 'Part paid', 6)], null, '2026-12-29').balance, 10);
  assert.equal(ledger([rec('2027-12-02', 'Paid', 8)], null, '2026-12-29').balance, -30);
});
test('a new year appears by itself', () => {
  const l = ledger([rec('2025-12-15', 'Paid', 1)], null, '2026-12-29');
  assert.deepEqual(l.years.map(y => y.status), ['Paid', 'Pending', 'Accruing']);
  assert.equal(l.balance, 30);
});
