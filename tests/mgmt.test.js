const test = require('node:test'), assert = require('node:assert'), fs = require('node:fs');
const books = require('../assets/www/desk/books.js'), mgmt = require('../assets/www/desk/mgmt.js');
const app = fs.readFileSync(__dirname + '/../assets/www/desk/app.js', 'utf8');
const part = app.slice(app.indexOf('function ledger()'), app.indexOf('function statementReport'));

test('every management report builds and drills down', () => {
  const data = { setup: { opening: { start: '2026-10-01' }, accounts: [{ name: 'B', opening: 100 }], channels: [{ name: 'CARD', rate: 0.02 }], suppliers: [] },
    sales: [{ day: '2026-12-05', branch: 'DHM', amounts: { CARD: 200 } }], bank: [{ id: 1, day: '2026-12-06', account: 'B', money_out: 30, type: 'Payment', category: 'Utilities' }], bills: [], cheques: [], statements: [] };
  const ledger = new Function('books', 'bookData', 'setup', 'sum', 'dayBefore', part + 'return ledger')(books, () => data, data.setup, a => a.reduce((t, x) => t + x, 0), d => new Date(Date.parse(d) - 864e5).toISOString().slice(0, 10));
  const all = mgmt.reports({ ledger, from: () => '2026-12-01', to: () => '2026-12-31', entries: (title, found) => ({ title, found }), nice: d => d, money: String,
    dayBefore: d => new Date(Date.parse(d) - 864e5).toISOString().slice(0, 10), sales: () => data.sales, bank: () => data.bank, budget: () => [], accounts: () => data.setup.accounts,
    openingDue: () => 0, forecast: () => [], wages: () => ({ slips: [{ id: 'a', period: '2026-12-01', employee_name: 'A', gross: 50, total_deductions: 0, net: 50 }], lines: [] }), petty: () => [], other: () => ({}) });
  for (const [id] of mgmt.LIST) {
    const m = all[id]();
    for (const r of m.rows) { assert.equal(r.c.length, m.head.length, id); for (const open of Object.values(r.d || {})) assert.ok(open(), id); }
  }
  const value = name => all.mgmt().rows.find(r => r.c[0] === name).c[1];
  assert.deepEqual([value('Sales'), value('Cash and bank')], [200, 70]);
});
