const test = require('node:test'), assert = require('node:assert');
const plan = require('../assets/www/desk/plan.js');
test('unused cash carries forward and a shortfall shows', () => {
  const s = plan.summary([{ batch: 1, amount: 11300 }, { batch: 2, amount: 40800 }, { batch: 0, amount: 9500 }], { 1: 15000, 2: 30000 });
  assert.deepEqual(s.map(b => [b.n, b.need, b.after]), [[1, 11300, 3700], [2, 40800, -7100]]);
});
test('a new month starts with the last month’s batches but no cash', () => {
  const saved = { months: { '2026-12': { batch: { A: 2 }, cash: { 2: 5 }, date: {} } } };
  assert.deepEqual(plan.forMonth(saved, '2027-01'), { batch: { A: 2 }, cash: {}, date: {} });
});
