const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const itemsSource = fs.readFileSync(path.join(__dirname, '..', 'assets', 'www', 'items.js'), 'utf8');

function renderItemLines(saved, transaction) {
  const box = { innerHTML: '', className: '' };
  const document = {
    getElementById: (id) => id === 'itemLines' ? box : null,
    addEventListener() {}
  };
  const localStorage = {
    getItem: () => saved,
    setItem() {}
  };
  const window = {};
  vm.runInNewContext(itemsSource, { document, localStorage, window });
  window.WoflItems.open(transaction);
  return box.innerHTML;
}

test('item module parses as JavaScript', () => {
  assert.doesNotThrow(() => new vm.Script(itemsSource));
});

test('untrusted item IDs and line values cannot inject HTML attributes or elements', () => {
  const badId = 'item" autofocus onfocus="alert(1)';
  const saved = JSON.stringify({
    items: [{ id: badId, name: 'Test item', uom_id: 'uom-1', pack_size: 1 }],
    uoms: [{ id: 'uom-1', name: 'kg' }]
  });
  const html = renderItemLines(saved, {
    lineItems: [{ itemId: badId, qty: '1" onfocus="alert(1)', price: '<img src=x onerror=alert(1)>' }]
  });

  assert.doesNotMatch(html, /<img/i);
  assert.doesNotMatch(html, /value="[^"]*"\s+onfocus=/i);
  assert.match(html, /&#34;/);
  assert.match(html, /&#60;img/);
});

test('corrupt local item catalogue falls back to an empty catalogue', () => {
  const html = renderItemLines('{broken json', { lineItems: [] });
  assert.match(html, /Item details/);
  assert.match(html, /Add item/);
});
