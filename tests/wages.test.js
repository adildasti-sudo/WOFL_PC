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
test('unpaid salary is owed, and a matched bank payment clears it without counting twice', () => {
  const bank = [{ id: 7, day: '2027-01-05', money_out: 100, type: 'Payroll / WPS', category: 'Payroll & Staff' }];
  const s = setup({ salary_books_from: '2026-12', salary_matches: [{ bank: 7, day: '2027-01-05', parts: [{ slip: 'a', amount: 100 }] }] });
  const slips = [slip('a', 100, '2027-01-05'), slip('b', 40)];
  const dec = books(data(s, bank, slips), '2026-12-31'), jan = books(data(s, bank, slips), '2027-01-31');
  assert.deepEqual([dec.wagesDue, jan.wagesDue], [140, 40]);
  assert.equal(jan.costs['Payroll & Staff'], 140);
  for (const t of [dec, jan]) assert.equal(t.totalAssets, t.totalFunds);
});
