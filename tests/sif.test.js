const test = require('node:test'), assert = require('node:assert');
const sif = require('../assets/www/desk/sif.js');

const company = { employer_id: '965625', routing_code: '302620122', iban: 'AE07 0331 2345 6789 0123 456' };
const person = x => ({ employee_code: 'E1', mol_id: '12345678901234', routing_code: '203320101', iban: 'AE07 0331 2345 6789 0123 456', join_date: '2025-01-01', ...x });
const slip = x => ({ employee_code: 'E1', employee_name: 'A', lop_days: 0, net: 5000, earnings: [{ label: 'Basic salary', amount: 3000 }, { label: 'Housing allowance', amount: 2000 }], ...x });
const run = o => sif.build({ company, month: '2026-11', slips: [slip()], staff: [person()], now: new Date('2026-12-01T06:05:09Z'), ...o });

test('writes the EDR and SCR lines and the file name', () => {
  const f = run();
  assert.equal(f.name, '0000000965625261201100509.SIF');
  assert.deepEqual(f.text.split('\r\n'), [
    'EDR,12345678901234,203320101,AE070331234567890123456,2026-11-01,2026-11-30,30,5000.00,0.00,0',
    'SCR,0000000965625,302620122,2026-12-01,1005,112026,1,5000.00,AED,AE070331234567890123456']);
});
test('a bonus is variable pay with its EVP line, and the total still adds up', () => {
  const f = run({ slips: [slip({ net: 5300.1, lop_days: 1.5, earnings: [...slip().earnings, { label: 'Bonus / adjustment', amount: 550.1 }] })] });
  const [edr, evp, scr] = f.text.split('\r\n');
  assert.match(edr, /,4750\.00,550\.10,2$/);
  assert.equal(evp, 'EVP,12345678901234,203320101,0.00,0.00,0.00,0.00,0.00,550.10,0.00');
  assert.match(scr, /,1,5300\.10,AED,AE\d{21}$/);
});
test('a new joiner starts on the joining date', () => {
  const f = run({ staff: [person({ join_date: '2026-11-21' })], slips: [slip({ lop_days: 20, net: 1666.67 })] });
  assert.match(f.text, /,2026-11-21,2026-11-30,10,1666\.67,0\.00,0/);
});
test('employees with missing or wrong details are left out and named', () => {
  const f = run({ staff: [person({ iban: 'AE080331234567890123456', mol_id: '123' })] });
  assert.equal(f.included.length, 0);
  assert.match(f.skipped[0].why, /14 digits.*IBAN is wrong/);
});
test('a salary card number is accepted and zero pay is not', () => {
  assert.equal(run({ staff: [person({ iban: '1234567890123456' })] }).included.length, 1);
  assert.equal(run({ slips: [slip({ net: 0 })] }).included.length, 0);
});
test('employer details are checked', () => {
  assert.equal(sif.employerProblems(company).length, 0);
  assert.equal(sif.employerProblems({}).length, 3);
});
test('leave salary and air ticket have their own EVP columns', () => {
  const f = run({ slips: [slip({ net: 5500, earnings: [{ label: 'Leave salary', amount: 4000 }, { label: 'Air ticket', amount: 1500 }] })] });
  const [edr, evp] = f.text.split('\r\n');
  assert.match(edr, /,0\.00,5500\.00,0$/);
  assert.equal(evp, 'EVP,12345678901234,203320101,0.00,0.00,0.00,1500.00,0.00,0.00,4000.00');
});

test('each MOL ID gets its own file, and a paid payslip keeps its old employer', () => {
  const employers = [{ id: 'a', name: 'A', employer_id: '0000000111111', routing_code: '302620122', iban: company.iban }, { id: 'b', name: 'B', employer_id: '0000000222222', routing_code: '302620122', iban: company.iban }];
  const staff = [person({ employer: 'a' }), person({ employee_code: 'E2', employer: 'b' }), person({ employee_code: 'E3' })];
  const slips = [slip(), slip({ employee_code: 'E2', net: 4000 }), slip({ employee_code: 'E3', employee_name: 'C' })];
  const out = sif.split({ employers, month: '2026-11', slips, staff, now: new Date('2026-12-01T06:05:09Z') });
  assert.deepEqual(out.files.map(f => [f.employer.name, f.included.map(x => x.code), f.total]), [['A', ['E1'], 5000], ['B', ['E2'], 4000]]);
  assert.match(out.files[1].text, /SCR,0000000222222,.*,1,4000\.00,AED,AE\d{21}$/);
  assert.match(out.files[1].name, /^0000000222222/);
  assert.deepEqual(out.unassigned.map(x => x.code), ['E3']);
  const moved = sif.split({ employers, month: '2026-11', slips: [slip({ employer: 'b' })], staff });
  assert.deepEqual(moved.files.map(f => f.employer.name), ['B']);
});

test('a card number is filled to 23 digits and a routing code for another bank is stopped', () => {
  assert.match(run({ staff: [person({ iban: '1234567890123456' })] }).text, /,00000001234567890123456,/);
  assert.match(run({ staff: [person({ routing_code: '600310101' })] }).skipped[0].why, /different bank/);
});

test('cash staff are listed apart and never go into a bank file', () => {
  const employers = [{ id: 'a', name: 'A', ...company }];
  const slips = [slip(), slip({ employee_code: 'CASH-ZAN', employee_name: 'Zan', net: 2800 })];
  const out = sif.split({ employers, month: '2026-11', slips, staff: [person({ employer: 'a' }), person({ employee_code: 'CASH-ZAN', employer: 'a' })] });
  assert.deepEqual(out.files[0].included.map(x => x.code), ['E1']);
  assert.deepEqual(out.cash, [{ code: 'CASH-ZAN', name: 'Zan', net: 2800 }]);
  assert.equal(out.unassigned.length, 0);
});

test('bank and routing code are found from each other', () => {
  const banks = require('../assets/www/desk/banks.js');
  assert.equal(banks.name('600310101'), 'Abu Dhabi Commercial Bank');
  assert.equal(banks.code('emirates nbd'), '202620103');
  assert.equal(banks.name('999999999'), '');
  assert.equal(new Set(banks.list.map(x => x[0])).size, banks.list.length);
  assert.equal(new Set(banks.list.map(x => x[1])).size, banks.list.length);
});
