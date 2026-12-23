const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const webDir = path.join(__dirname, '..', 'assets', 'www');
const itemsSource = fs.readFileSync(path.join(webDir, 'items.js'), 'utf8');
const indexSource = fs.readFileSync(path.join(webDir, 'index.html'), 'utf8');
const adminPageSource = fs.readFileSync(path.join(webDir, 'admin.html'), 'utf8');
const serviceWorkerSource = fs.readFileSync(path.join(webDir, 'sw.js'), 'utf8');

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

test('offline shell cache includes the current versioned app scripts', () => {
  assert.doesNotThrow(() => new vm.Script(serviceWorkerSource));
  assert.match(indexSource, /cloud\.js\?v=6/);
  assert.match(indexSource, /app\.js\?v=21/);
  assert.match(adminPageSource, /admin\.js\?v=7/);
  assert.match(adminPageSource, /admin-reports\.js\?v=7/);
  for (const file of ['./app.js?v=21', './cloud.js?v=6', './admin.js?v=7', './admin-reports.js?v=7']) {
    assert.ok(serviceWorkerSource.includes(file), `service worker pre-caches ${file}`);
  }
  assert.match(serviceWorkerSource, /wofl-petty-cash-v41/);
});
