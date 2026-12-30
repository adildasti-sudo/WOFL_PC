const test = require('node:test'), assert = require('node:assert');
const { tree } = require('../assets/www/desk/orgchart.js');
const p = (employee_code, reports_to, active = true) => ({ employee_code, reports_to, active });
test('builds the chart and keeps unplaced people apart', () => {
  const t = tree([p('A'), p('B', 'A'), p('C', 'B'), p('D'), p('E', 'X'), p('F', 'A', false)]);
  assert.equal(t.roots.length, 1);
  assert.equal(t.roots[0].team[0].team[0].e.employee_code, 'C');
  assert.deepEqual(t.alone.map(e => e.employee_code), ['D', 'E']);
});
test('finds people who report in a circle', () => {
  assert.deepEqual(tree([p('A', 'B'), p('B', 'A')]).loop.map(e => e.employee_code), ['A', 'B']);
});
