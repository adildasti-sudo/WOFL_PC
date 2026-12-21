const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const appSource = fs.readFileSync(path.join(__dirname, '..', 'assets', 'www', 'app.js'), 'utf8');

function getTotals(transactions) {
  const context = {
    document: { readyState: 'loading', addEventListener() {} },
    window: {}
  };
  vm.runInNewContext(appSource, context);
  return JSON.parse(vm.runInContext(`JSON.stringify(computeTotals(${JSON.stringify(transactions)}))`, context));
}

test('balances use approved values while expense requests are pending or rejected', () => {
  const totals = getTotals([
    { type: 'received', amount: 100 },
    { type: 'expense', amount: 10 },
    {
      type: 'expense', amount: 30, approvalStatus: 'pending', approvalIsNew: false,
      approvalSnapshot: { type: 'expense', amount: 20 }
    },
    { type: 'expense', amount: 7, approvalStatus: 'pending', approvalIsNew: true },
    { type: 'expense', amount: 4, approvalStatus: 'rejected', approvalIsNew: true }
  ]);

  assert.deepEqual(totals, { received: 100, expenses: 30, transferred: 0, balance: 70 });
});

test('balances count confirmed transfer receipts but exclude declined transfers', () => {
  const totals = getTotals([
    { type: 'received', amount: 100 },
    { type: 'received', amount: 25, source: 'transfer' },
    { type: 'transfer', amount: 30, transferStatus: 'pending' },
    { type: 'transfer', amount: 15, transferStatus: 'rejected' }
  ]);

  assert.deepEqual(totals, { received: 125, expenses: 0, transferred: 30, balance: 95 });
});
