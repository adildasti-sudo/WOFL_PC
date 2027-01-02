const test = require('node:test'), assert = require('node:assert');
const books = require('../assets/www/desk/books.js');
const text = 'Dubai Electricity & Water Authority (PJSC) Green Bill Tax Invoice 23/12/2026 Issue Date: Period: 19/11/2026 to 18/12/2026 101560547802 Invoice: 100027620200003 DEWA VAT No.: 2042063479 Account Number 06/01/2027 Due before Electricity 2,024.40 D Water 238.54 D Housing 0.00 D Sewerage 111.09 D Additional charges: 0.00 D Current month total: 2,374.03 D Previous bill balance: 5,116.23 D Total Due (incl. VAT) 7,000.00 D Current Month VAT: D 107.76';
test('DEWA bill: current charges, VAT and dates', () => {
  const b = books.dewaBill(text);
  assert.deepStrictEqual([b.invoice, b.accountNumber, b.issueDate, b.dueDate, b.total, b.vat], ['101560547802', '2042063479', '2026-12-23', '2027-01-06', 2374.03, 107.76]);
  assert.deepStrictEqual(b.lines.map(l => [l.kind, l.unitPrice, l.vatRate]), [['Electricity', 1928, 5], ['Water', 227.18, 5], ['Sewerage', 111.09, 0]]);
});
test('DEWA account: history first, blank when nothing fits', () => {
  const acc = [{ id: 'a', name: 'Electricity', active: true, account_type: 'expense' }, { id: 'b', name: 'Power', active: true, account_type: 'expense' }];
  assert.strictEqual(books.dewaAccount('Electricity', acc, []), 'a');
  assert.strictEqual(books.dewaAccount('Electricity', acc, [{ item_label: 'DEWA · Electricity', account_id: 'b' }]), 'b');
  assert.strictEqual(books.dewaAccount('Sewerage', acc, []), '');
});
