const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const adminSource = fs.readFileSync(path.join(__dirname, '..', 'assets', 'www', 'admin.js'), 'utf8');
const reportsSource = fs.readFileSync(path.join(__dirname, '..', 'assets', 'www', 'admin-reports.js'), 'utf8');

test('administrator script parses as JavaScript', () => {
  assert.doesNotThrow(() => new vm.Script(adminSource));
});

test('receipt archive records are marked before cloud files are deleted', () => {
  const start = adminSource.indexOf("$('admDeleteBtn').addEventListener('click'");
  assert.notEqual(start, -1, 'archive confirmation handler exists');
  const handler = adminSource.slice(start, adminSource.indexOf("log('admArchiveLog', `Done.", start));

  const markClaim = handler.indexOf("archive_reimbursement_receipts");
  const markTransaction = handler.indexOf(".update({ attachments })");
  const deleteFiles = handler.indexOf("storage.from(BUCKET).remove");

  assert.ok(markClaim >= 0, 'reimbursement receipts are marked archived');
  assert.ok(markTransaction >= 0, 'transaction receipts are marked archived');
  assert.ok(deleteFiles > markClaim && deleteFiles > markTransaction,
    'no cloud object is deleted until all database references have been archived');
  assert.match(handler, /\.eq\('updated_at', current\.updated_at\)/,
    'transaction updates use optimistic concurrency to preserve receipts added during ZIP preparation');
  assert.match(adminSource, /if \(pendingArchive\) \{[\s\S]*?Finish the previously downloaded archive/,
    'a pending cleanup cannot be discarded by starting another month');
});

test('administrator report pagination has deterministic unique tie-breakers', () => {
  assert.doesNotThrow(() => new vm.Script(reportsSource));
  assert.match(reportsSource, /\.order\('user_id'\)\.order\('uid'\)\.range\(/,
    'employee pages are ordered by the unique owner and UID pair');
  assert.match(reportsSource, /\.order\('created_at', \{ ascending: false \}\)\.order\('id', \{ ascending: false \}\)\.range\(/,
    'claim pages use the claim ID to break equal creation timestamps');
});
