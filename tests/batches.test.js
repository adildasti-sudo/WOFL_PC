const test = require('node:test'), assert = require('node:assert');
const b = require('../assets/www/desk/batches.js'), sif = require('../assets/www/desk/sif.js');

test('batches: money available pays the smallest balances in full, then part of the next', () => {
  assert.deepStrictEqual(b.fill(2500, [{ id: 'a', name: 'A', free: 3000 }, { id: 'b', name: 'B', free: 1000 }]), { b: 1000, a: 1500 });
});

test('batches: balance counts paid lines only, free amount counts every line', () => {
  const lines = [{ payslip_id: 1, amount: 400, paid_at: '2026-12-28' }, { payslip_id: 1, amount: 100 }];
  assert.deepStrictEqual(b.state({ id: 1, net: 1000 }, lines), { paid: 400, balance: 600, free: 500 });
});

test('batches: two part payments in the salary file add up to the payslip once', () => {
  const staff = [{ employee_code: 'E', mol_id: '12345678901234', routing_code: '302620122', iban: '123456789' }];
  const slip = { id: 1, employee_code: 'E', net: 1500, earnings: [{ label: 'Basic salary', amount: 1000 }, { label: 'Leave salary', amount: 300 }, { label: 'Air ticket', amount: 200 }] };
  const lines = [{ payslip_id: 1, batch: 1, method: 'WPS', amount: 1100 }, { payslip_id: 1, batch: 2, method: 'WPS', amount: 400 }];
  const files = lines.map(l => sif.build({ company: {}, month: '2026-12', staff, slips: b.sifSlips([l], [slip], lines) }));
  const rows = files.map(f => f.text.split('\r\n').map(r => r.split(',')));
  assert.deepStrictEqual(rows.map(r => [r[0][7], r[0][8]]), [['1000.00', '100.00'], ['0.00', '400.00']]);
  // air ticket then leave salary in the EVP lines
  assert.deepStrictEqual(rows.map(r => [r[1][6], r[1][9]]), [['100.00', '0.00'], ['100.00', '300.00']]);
});
