const test = require('node:test'), assert = require('node:assert');
const books = require('../assets/www/desk/books.js');

test('salary money without a matching reference settles the planned salaries of that time', () => {
  const plan = (id, day, payee, amount, ref) => ({ id, day, payee, amount, ref, kind: 'out', category: 'Payroll & Staff', status: 'Scheduled' });
  const items = [plan(1, '2026-12-31', 'Salaries December', 5000), plan(2, '2026-12-31', 'Staff visa', 900), plan(3, '2027-01-28', 'Salaries January', 5000)];
  const bank = [{ day: '2026-12-31', type: 'Payroll / WPS', money_out: 2000 }, { day: '2026-12-31', type: 'Payroll / WPS', money_out: 1000, ref: 'PAY-2612-B1' }];
  const left = books.remaining(items, bank, p => p.ref || 'P' + p.id);
  assert.deepEqual(items.map(p => left.get(p)), [2000, 900, 5000]);
});
