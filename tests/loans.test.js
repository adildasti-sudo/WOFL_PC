const test = require('node:test'), assert = require('node:assert');
const loans = require('../assets/www/desk/loans.js'), books = require('../assets/www/desk/books.js');

const loan = { id: 'L', kind: 'Loan', title: 'Loan', total: 1000, instalment: 300, first_month: '2026-11-01', last_month: null, status: 'Active', post_to_accounts: true, issued_on: '2026-10-20' };
const slip = (month, amount, paid) => ({ id: month, employee_name: 'A', period: month + '-01', pay_date: month + '-27', paid_at: paid ? month + '-27' : null, deductions: [{ label: 'Loan', amount, schedule_id: 'L' }] });

test('balance counts paid lines and receipts, drafts are shown apart', () => {
  const s = loans.state(loan, [slip('2026-11', 300, true), slip('2026-12', 300, false)], [{ schedule_id: 'L', day: '2026-12-02', amount: 100, kind: 'Repaid' }], '2026-12');
  assert.deepEqual([s.done, s.drafted, s.balance, s.label], [400, 300, 600, 'Active']);
  assert.deepEqual(s.rows.map(r => r.balance), [700, 600, 300]);
});
test('the projection skips drafted months, honours a skip and ends on the last few dirhams', () => {
  const p = loans.projection(loan, [slip('2026-12', 300, false)], [], [{ schedule_id: 'L', period: '2027-01-01', amount: 0 }], '2026-12');
  assert.deepEqual(p.map(r => [r.month, r.amount]), [['2027-01', 0], ['2027-02', 300], ['2027-03', 300], ['2027-04', 100]]);
});
test('completed, paused and future schedules are labelled', () => {
  assert.equal(loans.state(loan, [slip('2026-11', 1000, true)], [], '2026-12').label, 'Completed');
  assert.equal(loans.state({ ...loan, status: 'Paused', resume_month: '2027-02-01' }, [], [], '2026-12').label, 'Paused');
  assert.equal(loans.state({ ...loan, first_month: '2027-03-01' }, [], [], '2026-12').label, 'Upcoming');
});
test('recovery moves from the loan account to salary cost and the books still balance', () => {
  const recovered = loans.recovered([loan], [slip('2026-11', 300, true)], [{ id: 'w', schedule_id: 'L', day: '2026-11-28', amount: 100, kind: 'Written off' }]);
  assert.equal(recovered.length, 2);
  const data = { setup: { accounts: [{ name: 'A', opening: 10000 }], channels: [], suppliers: [], account_info: { 'Employee loans': { type: 'Other Current Asset' } }, loan_recoveries: recovered },
    sales: [], bills: [], cheques: [], bank: [{ day: '2026-10-20', type: 'Other payment', category: 'Employee loans', money_out: 1000 }, { day: '2026-11-27', type: 'Payroll / WPS', category: 'Payroll & Staff', money_out: 2700 }] };
  const t = books(data, '2026-11-30');
  assert.ok(Math.abs(t.totalAssets - t.totalFunds) < 0.001);
  assert.equal(t.holdings, 600);
  assert.equal(t.costs['Payroll & Staff'], 3100);
});
