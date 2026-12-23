const assert = require('node:assert/strict');
const test = require('node:test');
const { team, categories, chosenCategories } = require('../assets/www/publish.js');

test('publishing another user\'s team keeps the published IDs and adds only new names', () => {
  const out = team([{ uid: 'p1', name: 'Ali' }], [{ uid: 's1', name: ' ali ' }, { uid: 's2', name: 'Sara' }], []);
  assert.deepEqual(out.map((x) => [x.member.uid, x.isNew]), [['p1', false], ['s2', true]]);
});

test('categories merge without dropping any, and unticked ones are not lost from history', () => {
  const list = categories(
    [{ name: 'Food', subcategories: ['Lunch'] }, { name: 'Old', subcategories: ['x'], inactive: true }],
    [{ name: 'food', subcategories: ['lunch', 'Dinner'] }, { name: 'Fuel', subcategories: ['Diesel'] }]);
  assert.deepEqual(chosenCategories(list, new Map()), [
    { name: 'Food', subcategories: ['Lunch', 'Dinner'] },
    { name: 'Old', subcategories: ['x'], inactive: true },
    { name: 'Fuel', subcategories: ['Diesel'] }]);
  assert.deepEqual(chosenCategories(list, new Map([['Food', false], ['Fuel', false]])).map((c) => [c.name, !!c.inactive]),
    [['Food', true], ['Old', true]]);
});

test('two published members with the same name both stay', () => {
  const out = team([{ uid: 'a', name: 'Ali' }, { uid: 'b', name: 'Ali' }], [{ uid: 'c', name: 'ali' }], []);
  assert.deepEqual(out.map((x) => x.member.uid), ['a', 'b']);
});
