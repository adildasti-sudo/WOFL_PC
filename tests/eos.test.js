const test = require('node:test'), assert = require('node:assert');
const eos = require('../assets/www/desk/eos.js');
const base = { join: '2020-01-01', end: '2026-12-31', basic: 3000, housing: 1500, reason: 'resign', pattern: 'full', leaveTaken: 210 };
const get = (r, label) => r.earn.find(l => l.label.startsWith(label)).amount;
test('gratuity uses 21 days for five years then 30', () => {
  const r = eos(base);
  assert.equal(r.full, 7);
  assert.equal(get(r, 'Gratuity: first'), 10500);
  assert.equal(get(r, 'Gratuity: after'), 6000);
  assert.equal(get(r, 'Unused annual leave'), 0);
});
test('under one year, and unpaid days, remove gratuity', () => {
  assert.equal(get(eos({ ...base, join: '2026-02-01' }), 'Gratuity'), 0);
  assert.equal(get(eos({ ...base, join: '2026-01-01' }), 'Gratuity'), 2100);
  assert.equal(get(eos({ ...base, join: '2026-01-01', unpaidDays: 1 }), 'Gratuity'), 0);
});
test('ceiling, notice and deadlines', () => {
  assert.equal(eos({ ...base, join: '1980-01-01' }).earn.filter(l => l.label.startsWith('Gratuity')).reduce((t, l) => t + l.amount, 0), 4500 * 24);
  const r = eos({ ...base, noticeBy: 'employee', noticeUnserved: 30, loan: 500 });
  assert.equal(r.deductions, 5000);
  assert.equal(r.due, '2027-01-14');
  assert.equal(eos({ ...base, reason: 'death' }).due, '2027-01-10');
  assert.ok([...r.earn, ...r.cut].every(l => l.law));
});
