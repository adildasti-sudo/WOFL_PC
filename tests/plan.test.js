const test = require('node:test'), assert = require('node:assert');
const plan = require('../assets/www/desk/plan.js');
const sum = plan.summary([{ batch: 1, amount: 100 }, { batch: 2, amount: 50 }, { batch: 0, amount: 9 }]);
test('dated batches become cashflow lines, and saving again changes nothing', () => {
  const want = plan.entries('2026-12', 'December 2026', { 1: '2027-01-05' }, sum);
  assert.deepEqual(want.map(w => [w.ref, w.amount, w.category]), [['PAY-2612-B1', 100, 'Payroll & Staff']]);
  assert.deepEqual(plan.changes('2026-12', [], want).insert, want);
  assert.deepEqual(plan.changes('2026-12', [{ id: 1, ...want[0], amount: '100.00' }], want), { insert: [], update: [] });
  assert.deepEqual(plan.changes('2026-12', [{ id: 1, ...want[0] }], []).update, [{ id: 1, status: 'Cancelled' }]);
});
test('paid cash lines are entered once and removed on undo', () => {
  const line = { id: 'x', method: 'Cash', paid_at: '2027-01-05', period: '2026-12-01', run: 'Salary', payslip_id: 's', amount: 100 };
  const base = { slips: [{ id: 's', employee_code: 'A', employee_name: 'One' }], batchOf: () => 2, account: 'Cash', type: 'Payroll / WPS', since: '2026-12-30' };
  const [made] = plan.cashEntries({ ...base, lines: [line, { ...line, id: 'w', method: 'WPS' }], existing: [] }).insert;
  assert.equal(made.ref, 'PAY-2612-B2');
  assert.deepEqual(plan.cashEntries({ ...base, lines: [line], existing: [{ id: 7, ...made }] }), { insert: [], link: [], remove: [] });
  assert.deepEqual(plan.cashEntries({ ...base, lines: [line], existing: [{ id: 7, ...made, ref: null }] }).link, [{ id: 7, ref: 'PAY-2612-B2' }]);
  assert.deepEqual(plan.cashEntries({ ...base, lines: [{ ...line, paid_at: null }], existing: [{ id: 7, ...made }] }).remove, [7]);
});
