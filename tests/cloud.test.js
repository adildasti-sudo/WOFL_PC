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

function getClaimProcessor(claim, rpcResult) {
  const calls = [];
  const pathsRemoved = [];
  const storage = {
    upload: async (path, _blob, options) => { calls.push({ uploadPath: path, options }); return { error: null }; },
    remove: async (paths) => { pathsRemoved.push(...paths); return { error: null }; }
  };
  const supabaseClient = {
    auth: { onAuthStateChange() {} },
    storage: { from: () => storage },
    rpc: async (name, args) => { calls.push({ rpc: name, args }); return rpcResult; }
  };
  const window = {
    WOFL_CLOUD: { url: 'https://example.invalid', anonKey: 'test-key' },
    supabase: { createClient: () => supabaseClient }
  };
  vm.runInNewContext(cloudSource, { window, Blob, Uint8Array, atob });
  let saved = claim;
  window.Cloud.attach({
    dbGetByUid: async () => saved,
    dbPut: async (_store, record) => { saved = record; }
  });
  return {
    processClaim: window.Cloud._test.processClaim,
    calls,
    pathsRemoved,
    getSaved: () => saved
  };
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

test('claim sync uploads receipts and submits their cloud paths', async () => {
  const claim = {
    uid: 'claim-id', amount: 25, expenseDate: '2026-12-01', category: 'Travel',
    description: 'Taxi', status: 'queued',
    attachments: [{ id: 'receipt-id', name: 'receipt.jpg', mime: 'image/jpeg', size: 1, dataUrl: 'data:image/jpeg;base64,QQ==' }]
  };
  const harness = getClaimProcessor(claim, { data: null, error: null });
  await harness.processClaim({ uid: claim.uid, deleted: false }, 'owner-id');

  assert.equal(harness.calls[0].uploadPath, 'owner-id/claim-id/receipt-id.jpg');
  assert.equal(harness.calls[1].rpc, 'submit_reimbursement_claim');
  assert.equal(harness.calls[1].args.p_attachments[0].path, 'owner-id/claim-id/receipt-id.jpg');
  assert.equal(harness.getSaved().status, 'submitted');
  assert.equal('dataUrl' in harness.getSaved().attachments[0], false);
});

test('claim cancellation removes receipt files only when the server cancels it', async () => {
  const claim = { uid: 'claim-id', status: 'cancelling', attachments: [{ path: 'owner-id/claim-id/receipt-id.jpg' }] };
  const harness = getClaimProcessor(claim, { data: true, error: null });
  await harness.processClaim({ uid: claim.uid, deleted: true, paths: ['owner-id/claim-id/receipt-id.jpg'] }, 'owner-id');

  assert.deepEqual(harness.pathsRemoved, ['owner-id/claim-id/receipt-id.jpg']);
  assert.equal(harness.getSaved().status, 'cancelled');
  assert.deepEqual(Array.from(harness.getSaved().attachments), []);
});

test('claim cancellation keeps receipt files when the claim is no longer cancellable', async () => {
  const claim = { uid: 'claim-id', status: 'cancelling', attachments: [{ path: 'owner-id/claim-id/receipt-id.jpg' }] };
  const harness = getClaimProcessor(claim, { data: false, error: null });
  await harness.processClaim({ uid: claim.uid, deleted: true, paths: ['owner-id/claim-id/receipt-id.jpg'] }, 'owner-id');

  assert.deepEqual(harness.pathsRemoved, []);
  assert.equal(harness.getSaved().status, 'cancelled');
  assert.equal(harness.getSaved().attachments.length, 1);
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
