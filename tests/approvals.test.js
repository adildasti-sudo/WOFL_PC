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

function validateBackup(backup) {
  const context = {
    document: { readyState: 'loading', addEventListener() {} },
    window: {}
  };
  vm.runInNewContext(appSource, context);
  return JSON.parse(vm.runInContext(`JSON.stringify(validateBackup(${JSON.stringify(backup)}))`, context));
}

test('balances use approved values while expense requests are pending or rejected', () => {
  const totals = getTotals([
    { type: 'received', amount: 100 },
    { type: 'expense', amount: 10 },
    {
      type: 'expense', amount: 30, approvalStatus: 'pending', approvalIsNew: false,
      approvalSnapshot: { type: 'expense', amount: 20 }
    },
    {
      type: 'expense', amount: 35, approvalStatus: 'needs_changes', approvalIsNew: false,
      approvalSnapshot: { type: 'expense', amount: 25 }
    },
    { type: 'expense', amount: 7, approvalStatus: 'pending', approvalIsNew: true },
    { type: 'expense', amount: 6, approvalStatus: 'needs_changes', approvalIsNew: true },
    { type: 'expense', amount: 4, approvalStatus: 'rejected', approvalIsNew: true }
  ]);

  assert.deepEqual(totals, { received: 100, expenses: 55, transferred: 0, balance: 45 });
});

test('version 5 backups preserve claims and device settings; older backups default to none', () => {
  const base = {
    format: 'wofl-petty-cash-backup', ownerId: null,
    data: { profile: null, employees: [], transactions: [], categories: [] }
  };
  const claim = { id: 1, uid: 'claim-uid', amount: 25, status: 'paid', attachments: [] };
  const current = validateBackup({
    ...base,
    version: 5,
    data: {
      ...base.data,
      reimbursements: [claim],
      settings: {
        appearance: 'dark', companyPolicies: { receiptRequired: true }, accountFloatLimit: 500,
        companyVendors: [{ id: 'vendor-1', name: 'Test supplier', vendorTrn: 'TRN-1' }]
      }
    }
  });
  assert.deepEqual(current.reimbursements, [claim]);
  assert.equal(current.settings.appearance, 'dark');
  assert.equal(current.settings.accountFloatLimit, 500);
  assert.equal(current.settings.companyVendors[0].id, 'vendor-1');

  const older = validateBackup({ ...base, version: 3 });
  assert.deepEqual(older.reimbursements, []);
});

test('backup validation rejects malformed reimbursement data', () => {
  const backup = {
    format: 'wofl-petty-cash-backup', version: 4, ownerId: null,
    data: { profile: null, employees: [], transactions: [], reimbursements: [{ amount: 10 }], categories: [] }
  };
  assert.throws(() => validateBackup(backup), /invalid reimbursement data/i);
});

test('backup validation rejects malformed device settings', () => {
  const backup = {
    format: 'wofl-petty-cash-backup', version: 5, ownerId: null,
    data: { profile: null, employees: [], transactions: [], reimbursements: [], categories: [], settings: [] }
  };
  assert.throws(() => validateBackup(backup), /invalid settings data/i);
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
