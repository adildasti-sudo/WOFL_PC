const test = require('node:test'), assert = require('node:assert');
const w = require('../assets/www/desk/wages.js'), books = require('../assets/www/desk/books.js');
const slip = (id, net, paid_at = null) => ({ id, net, paid_at, period: '2026-12-01', employee_code: id, employee_name: id });
const setup = extra => ({ opening: { start: '2026-10-01' }, accounts: [{ name: 'B', opening: 1000 }], channels: [], suppliers: [], ...extra });
const data = (s, bank, slips) => ({ setup: s, sales: [], bank, bills: [], cheques: [], statements: [], wages: { slips, lines: [] } });

test('suggests only an exact total', () => {
  const open = w.items([slip('a', 100), slip('b', 250), slip('CASH-x', 50)], [], []);
  assert.deepEqual(w.suggest(350, open).map(x => x.slip), ['a', 'b']);
  assert.equal(w.suggest(300, open).length, 0);
});
test('keeps the remaining payroll line available for split bank transfers', () => {
  const s = slip('a', 1000, '2027-01-05');
  const line = { id: 'line-a', payslip_id: 'a', amount: 1000, method: 'Bank transfer', payment_kind: 'Salary' };
  const open = w.items([s], [line], [{ bank: 7, parts: [{ slip: 'a', line: 'line-a', amount: 600, marked: false }] }]);
  assert.equal(open.length, 1);
  assert.equal(open[0].amount, 400);
  assert.equal(open[0].matchedAmount, 600);
});
test('separate salary and bonus lines can be suggested to separate transfers', () => {
  const s = slip('a', 1200);
  const lines = [
    { id: 'salary', payslip_id: 'a', amount: 1000, method: 'WPS', payment_kind: 'Salary', transfer_ref: 'PAY-SAL' },
    { id: 'bonus', payslip_id: 'a', amount: 200, method: 'Bank transfer', payment_kind: 'Bonus / adjustment', transfer_ref: 'PAY-BONUS' }
  ];
  const open = w.items([s], lines, []);
  assert.deepEqual(w.suggest(200, open, 'PAY-BONUS').map(x => x.line), ['bonus']);
  assert.deepEqual(w.suggest(1000, open, 'PAY-SAL').map(x => x.line), ['salary']);
});
test('unpaid salary is owed, and a matched bank payment clears it without counting twice', () => {
  const bank = [{ id: 7, day: '2027-01-05', money_out: 100, type: 'Payroll / WPS', category: 'Payroll & Staff' }];
  const s = setup({ salary_books_from: '2026-12', salary_matches: [{ bank: 7, day: '2027-01-05', parts: [{ slip: 'a', amount: 100 }] }] });
  const slips = [slip('a', 100, '2027-01-05'), slip('b', 40)];
  const dec = books(data(s, bank, slips), '2026-12-31'), jan = books(data(s, bank, slips), '2027-01-31');
  assert.deepEqual([dec.wagesDue, jan.wagesDue], [140, 40]);
  assert.equal(jan.costs['Payroll & Staff'], 140);
  for (const t of [dec, jan]) assert.equal(t.totalAssets, t.totalFunds);
});
test('bank match queue respects the ERP start month and hides matched IDs regardless of JSON type', () => {
  const bank = [
    { id: 10, day: '2026-11-30', money_out: 100, type: 'Payroll / WPS' },
    { id: 11, day: '2026-12-30', money_out: 200, type: 'Payroll / WPS' },
    { id: 12, day: '2027-01-05', money_out: 300, type: 'Payroll / WPS' }
  ];
  assert.deepEqual(w.unmatchedBank(bank, [{ bank: '11' }], '2026-12').map(x => x.id), [12]);
  assert.deepEqual(w.unmatchedBank(bank, [], '2027-12'), []);
  assert.deepEqual(w.unmatchedBank(bank, [], null), []);
});
