const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const cloudSource = fs.readFileSync(path.join(__dirname, '..', 'assets', 'www', 'cloud.js'), 'utf8');

function getUploadAttachment(storage) {
  const window = {
    WOFL_CLOUD: { url: 'https://example.invalid', anonKey: 'test-key' },
    supabase: { createClient: () => ({ auth: { onAuthStateChange() {} }, storage: { from: () => storage } }) }
  };
  vm.runInNewContext(cloudSource, { window, Blob, Uint8Array, atob });
  return window.Cloud._test.uploadAttachment;
}

test('receipt uploads cannot replace an existing object', async () => {
  let uploadOptions;
  const uploadAttachment = getUploadAttachment({
    upload: async (_path, _blob, options) => { uploadOptions = options; return { error: null }; },
    download: async () => ({ data: null, error: new Error('not found') })
  });

  const path = await uploadAttachment('owner-id', 'transaction-id', {
    id: 'receipt-id', mime: 'image/jpeg', dataUrl: 'data:image/jpeg;base64,QQ=='
  });

  assert.equal(uploadOptions.upsert, false);
  assert.equal(path, 'owner-id/transaction-id/receipt-id.jpg');
});

test('a retry recognizes a receipt that uploaded before a failed sync response', async () => {
  let downloadedPath;
  const uploadAttachment = getUploadAttachment({
    upload: async () => ({ error: new Error('already exists') }),
    download: async (path) => { downloadedPath = path; return { data: new Blob(['receipt']), error: null }; }
  });

  const path = await uploadAttachment('owner-id', 'transaction-id', {
    id: 'receipt-id', mime: 'image/webp', dataUrl: 'data:image/webp;base64,QQ=='
  });

  assert.equal(downloadedPath, path);
  assert.equal(path, 'owner-id/transaction-id/receipt-id.webp');
});

test('a failed upload with no existing object keeps the upload error', async () => {
  const uploadError = new Error('upload failed');
  const uploadAttachment = getUploadAttachment({
    upload: async () => ({ error: uploadError }),
    download: async () => ({ data: null, error: new Error('not found') })
  });

  await assert.rejects(uploadAttachment('owner-id', 'transaction-id', {
    id: 'receipt-id', mime: 'application/pdf', dataUrl: 'data:application/pdf;base64,QQ=='
  }), (error) => error === uploadError);
});
