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

function getTransactionRow(transaction) {
  const window = {
    WOFL_CLOUD: { url: 'https://example.invalid', anonKey: 'test-key' },
    supabase: { createClient: () => ({ auth: { onAuthStateChange() {} } }) }
  };
  vm.runInNewContext(cloudSource, { window, Blob, Uint8Array, atob });
  return window.Cloud._test.txnRow(transaction, 'user-id');
}

function getLocalTransaction(row) {
  const window = {
    WOFL_CLOUD: { url: 'https://example.invalid', anonKey: 'test-key' },
    supabase: { createClient: () => ({ auth: { onAuthStateChange() {} } }) }
  };
  vm.runInNewContext(cloudSource, { window, Blob, Uint8Array, atob });
  return window.Cloud._test.localTxnFromRow(row, null, new Map());
}

function getVendorRequestHelpers(client) {
  const window = {
    WOFL_CLOUD: { url: 'https://example.invalid', anonKey: 'test-key' },
    supabase: { createClient: () => client }
  };
  vm.runInNewContext(cloudSource, { window, Blob, Uint8Array, atob });
  return { ...window.Cloud._test, attach: window.Cloud.attach };
}

async function processRecoveryRedirect(href, auth) {
  let cleanedUrl;
  const window = {
    WOFL_CLOUD: { url: 'https://example.invalid', anonKey: 'test-key' },
    location: { href },
    history: { replaceState: (_state, _title, url) => { cleanedUrl = url; } },
    supabase: { createClient: () => ({ auth: { ...auth, onAuthStateChange() {} } }) }
  };
  vm.runInNewContext(cloudSource, { window, Blob, Uint8Array, atob, URL, URLSearchParams, document: { title: 'WOFL' } });
  const result = await window.Cloud.processRecoveryRedirect();
  return { result, cleanedUrl };
}

async function requestPasswordReset() {
  let request;
  const window = {
    WOFL_CLOUD: { url: 'https://example.invalid', anonKey: 'test-key' },
    location: { origin: 'https://example.invalid', pathname: '/index.html' },
    supabase: {
      createClient: () => ({
        auth: {
          onAuthStateChange() {},
          resetPasswordForEmail: async (email, options) => { request = { email, options }; return { error: null }; }
        }
      })
    }
  };
  vm.runInNewContext(cloudSource, { window, Blob, Uint8Array, atob, URL });
  await window.Cloud.resetPassword('staff@example.test');
  return request;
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

test('optional supplier details sync without calculating VAT', () => {
  const row = getTransactionRow({
    uid: 'txn-id', type: 'expense', amount: 25, date: '2026-12-01',
    vendorId: 'vendor-uuid', vendor: 'Local supplier', invoiceNumber: 'INV-42', vatAmount: 1.25, vendorTrn: 'TRN-100'
  });
  assert.equal(row.vendor_id, 'vendor-uuid');
  assert.equal(row.vendor, 'Local supplier');
  assert.equal(row.invoice_number, 'INV-42');
  assert.equal(row.vat_amount, 1.25);
  assert.equal(row.vendor_trn, 'TRN-100');

  const withoutDetails = getTransactionRow({ uid: 'txn-2', type: 'expense', amount: 25, date: '2026-12-01' });
  assert.equal(withoutDetails.vendor, null);
  assert.equal(withoutDetails.invoice_number, null);
  assert.equal(withoutDetails.vat_amount, null);
  assert.equal(withoutDetails.vendor_trn, null);
});

test('managed vendor id is retained when transactions download from Supabase', () => {
  const transaction = getLocalTransaction({
    uid: 'txn-id', type: 'expense', amount: '25.00', txn_date: '2026-12-01',
    vendor_id: 'vendor-uuid', vendor: 'Local supplier', invoice_number: 'INV-42',
    vat_amount: null, vendor_trn: 'TRN-100', attachments: []
  });
  assert.equal(transaction.vendorId, 'vendor-uuid');
  assert.equal(transaction.vendor, 'Local supplier');
  assert.equal(transaction.invoiceNumber, 'INV-42');
});

test('staff vendor proposal calls the approval RPC with the submitted details', async () => {
  let call;
  const helpers = getVendorRequestHelpers({
    auth: { onAuthStateChange() {} },
    rpc: async (name, args) => { call = { name, args }; return { data: 17, error: null }; }
  });

  const result = await helpers.requestVendor('Example Market', 'TRN-100');

  assert.equal(result, 17);
  assert.equal(call.name, 'submit_vendor_request');
  assert.deepEqual(JSON.parse(JSON.stringify(call.args)), { p_name: 'Example Market', p_vendor_trn: 'TRN-100' });
});

test('staff vendor request status sync preserves admin decision details locally', async () => {
  const source = [{
    id: 17, requested_name: 'Example Market', requested_trn: 'TRN-100', status: 'approved',
    decision_action: 'approve_modified', decision_reason: null, approved_vendor_id: 'vendor-1',
    approved_name: 'Example Market LLC', approved_trn: 'TRN-200', created_at: '2026-12-01T10:00:00Z',
    decided_at: '2026-12-02T10:00:00Z'
  }];
  const client = {
    auth: { onAuthStateChange() {} },
    from: (table) => ({
      select: () => ({
        order: () => ({
          limit: async () => ({ data: table === 'vendor_requests' ? source : [], error: null })
        })
      })
    })
  };
  const helpers = getVendorRequestHelpers(client);
  let saved;
  helpers.attach({
    dbGet: async () => null,
    dbPut: async (_store, record) => { saved = record; }
  });

  assert.equal(await helpers.pullVendorRequests(), true);
  assert.equal(saved.id, 'vendorRequests');
  assert.deepEqual(JSON.parse(JSON.stringify(saved.requests[0])), {
    id: 17, requestedName: 'Example Market', requestedTrn: 'TRN-100', status: 'approved',
    decisionAction: 'approve_modified', decisionReason: null, approvedVendorId: 'vendor-1',
    approvedName: 'Example Market LLC', approvedTrn: 'TRN-200', createdAt: '2026-12-01T10:00:00Z',
    decidedAt: '2026-12-02T10:00:00Z'
  });
});

test('password recovery sets the reset session and removes tokens from the URL', async () => {
  let session;
  const { result, cleanedUrl } = await processRecoveryRedirect(
    'https://example.invalid/index.html#access_token=access&refresh_token=refresh&type=recovery',
    { setSession: async (value) => { session = value; return { error: null }; } }
  );

  assert.equal(result.active, true);
  assert.equal(session.access_token, 'access');
  assert.equal(session.refresh_token, 'refresh');
  assert.equal(cleanedUrl, '/index.html');
});

test('password reset redirects to the recovery-enabled app URL', async () => {
  const request = await requestPasswordReset();
  assert.equal(request.email, 'staff@example.test');
  assert.equal(request.options.redirectTo, 'https://example.invalid/index.html?password_recovery=1');
});

test('password recovery exchanges a PKCE callback code', async () => {
  let exchangedCode;
  const { result, cleanedUrl } = await processRecoveryRedirect(
    'https://example.invalid/index.html?password_recovery=1&code=one-time-code',
    { exchangeCodeForSession: async (code) => { exchangedCode = code; return { error: null }; } }
  );

  assert.equal(result.active, true);
  assert.equal(exchangedCode, 'one-time-code');
  assert.equal(cleanedUrl, '/index.html');
});

test('expired password recovery links show the auth error and remove URL tokens', async () => {
  const { result, cleanedUrl } = await processRecoveryRedirect(
    'https://example.invalid/index.html#type=recovery&error=access_denied&error_description=Link%20expired',
    { setSession: async () => { throw new Error('Should not set an expired session'); } }
  );

  assert.equal(result.active, true);
  assert.equal(result.error, 'Link expired');
  assert.equal(cleanedUrl, '/index.html');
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

// ---------------------------------------------------------------------------
// Audit fixes: withdrawing unapproved entries, dismissed requests, totals, reset link
// ---------------------------------------------------------------------------

// A chainable stand-in for the Supabase query builder: every filter returns the builder,
// awaiting it yields the rows registered for that table.
function fakeSupabase(tables = {}, rpcResults = {}) {
  const log = { rpc: [], removed: [], updates: [] };
  const builder = (table) => {
    const b = {
      select: () => b, eq: () => b, is: () => b, order: () => b, limit: () => b, gte: () => b, range: () => b,
      update: (values) => { log.updates.push({ table, values }); return b; },
      maybeSingle: async () => ({ data: null, error: null }),
      then: (resolve, reject) => Promise.resolve({ data: tables[table] || [], error: null }).then(resolve, reject)
    };
    return b;
  };
  const client = {
    auth: { onAuthStateChange() {} },
    from: builder,
    rpc: async (name, args) => { log.rpc.push({ name, args }); return { data: rpcResults[name] ?? null, error: null }; },
    storage: { from: () => ({ remove: async (paths) => { log.removed.push(...paths); return { error: null }; } }) }
  };
  return { client, log };
}

function cloudWith(client, extraConfig = {}, extraWindow = {}) {
  const window = {
    WOFL_CLOUD: { url: 'https://example.invalid', anonKey: 'test-key', ...extraConfig },
    supabase: { createClient: () => client },
    ...extraWindow
  };
  vm.runInNewContext(cloudSource, { window, Blob, Uint8Array, atob, URL });
  return window.Cloud;
}

function memoryHost(seed = {}) {
  const stores = { outbox: new Map(), meta: new Map(), transactions: new Map(), ...seed };
  const put = [];
  return {
    stores, put,
    dbGet: async (store, key) => (stores[store] && stores[store].get(key)) || undefined,
    dbGetAll: async (store) => [...((stores[store] && stores[store].values()) || [])],
    dbGetByUid: async (store, uid) => [...((stores[store] && stores[store].values()) || [])].find((r) => r.uid === uid) || null,
    dbPut: async (store, record) => { put.push({ store, record }); (stores[store] ||= new Map()).set(record.key || record.id || record.uid, record); },
    dbDelete: async () => {}
  };
}

test('cloud pagination drains more than one page of identical timestamps without duplicates', async () => {
  const cloud = cloudWith(fakeSupabase().client);
  const rows = Array.from({ length: 1203 }, (_, i) => ({
    uid: `uid-${String(i).padStart(4, '0')}`,
    updated_at: '2026-12-22T12:00:00.000Z'
  }));
  const cursors = [];
  const seen = [];
  const compare = (a, b) => a.updated_at.localeCompare(b.updated_at) || a.uid.localeCompare(b.uid);
  const makeQuery = (cursor) => {
    let size = 0;
    cursors.push(cursor && cursor.uid);
    return {
      order() { return this; },
      limit(value) { size = value; return this; },
      then(resolve, reject) {
        const page = rows.filter((row) => !cursor || compare(row, cursor) > 0).sort(compare).slice(0, size);
        return Promise.resolve({ data: page, error: null }).then(resolve, reject);
      }
    };
  };

  await cloud._test.forEachPage(makeQuery, async (row) => { seen.push(row.uid); });

  assert.deepEqual(cursors, [null, 'uid-0499', 'uid-0999']);
  assert.equal(seen.length, rows.length);
  assert.equal(new Set(seen).size, rows.length);
  assert.equal(seen[0], 'uid-0000');
  assert.equal(seen.at(-1), 'uid-1202');
  assert.equal(cloud._test.overlapCursor('2026-12-22T12:00:00.000Z'), '2026-12-22T11:59:59.000Z');
});

test('keyset pagination still reaches a row moved forward during a sync', async () => {
  const cloud = cloudWith(fakeSupabase().client);
  const rows = Array.from({ length: 1203 }, (_, i) => ({
    uid: `uid-${String(i).padStart(4, '0')}`,
    updated_at: '2026-12-22T12:00:00.000Z'
  }));
  const seen = [];
  let moved = false;
  const compare = (a, b) => a.updated_at.localeCompare(b.updated_at) || a.uid.localeCompare(b.uid);
  const makeQuery = (cursor) => ({
    order() { return this; },
    limit() { return this; },
    then(resolve, reject) {
      const page = rows.filter((row) => !cursor || compare(row, cursor) > 0).sort(compare).slice(0, 500);
      return Promise.resolve({ data: page, error: null }).then(resolve, reject);
    }
  });

  await cloud._test.forEachPage(makeQuery, async (row) => {
    seen.push(row.uid);
    if (!moved) {
      moved = true;
      rows[0].updated_at = '2026-12-22T13:00:00.000Z';
    }
  });

  assert.equal(new Set(seen).size, rows.length);
  assert.ok(seen.includes('uid-0000'));
  assert.ok(seen.length >= rows.length);
});

test('deleting an entry that was never approved closes its approval request', async () => {
  const { client, log } = fakeSupabase();
  const cloud = cloudWith(client);
  const host = memoryHost();
  cloud.attach(host);
  await cloud._test.processTxn({ uid: 'u1', deleted: true, withdraw: true, paths: ['owner/u1/a.webp'] }, 'owner');
  const names = log.rpc.map((call) => call.name);
  assert.deepEqual(names, ['withdraw_change_request', 'cancel_cash_transfer']);
  assert.equal(log.rpc[0].args.p_uid, 'u1');
  assert.deepEqual(log.removed, ['owner/u1/a.webp']);
});

test('deleting an approved entry does not withdraw anything', async () => {
  const { client, log } = fakeSupabase();
  const cloud = cloudWith(client);
  cloud.attach(memoryHost());
  await cloud._test.processTxn({ uid: 'u1', deleted: true, withdraw: false, paths: [] }, 'owner');
  assert.deepEqual(log.rpc.map((call) => call.name), ['cancel_cash_transfer']);
});

test('only never-approved entries are marked for withdrawal when deleted', async () => {
  const { client } = fakeSupabase();
  const cloud = cloudWith(client);
  const host = memoryHost();
  cloud.attach(host);
  const queue = async (entry) => {
    await cloud.queueTxnDelete({ attachments: [], ...entry });
    return host.stores.outbox.get(`txn:${entry.uid}`);
  };
  assert.equal((await queue({ uid: 'new-pending', approvalIsNew: true, approvalStatus: 'pending' })).withdraw, true);
  assert.equal((await queue({ uid: 'new-sent-back', approvalIsNew: true, approvalStatus: 'needs_changes' })).withdraw, true);
  assert.equal((await queue({ uid: 'new-rejected', approvalIsNew: true, approvalStatus: 'rejected' })).withdraw, true);
  assert.equal((await queue({ uid: 'approved', approvalIsNew: true, approvalStatus: 'approved' })).withdraw, false);
  assert.equal((await queue({ uid: 'edit-pending', approvalIsNew: false, approvalStatus: 'pending' })).withdraw, false);
  assert.equal((await queue({ uid: 'plain' })).withdraw, false);
});

test('a dismissed approval request does not bring a deleted entry back', async () => {
  const request = (extra) => ({
    id: 1, uid: 'u1', status: 'pending', decision_reason: null, old_row: null, created_at: '2026-01-01T00:00:00Z',
    new_row: { uid: 'u1', type: 'expense', amount: 5, txn_date: '2026-01-01', notes: 'lunch', attachments: [] },
    ...extra
  });
  for (const [label, dismissed, expectRestored] of [['dismissed', '2026-01-02T00:00:00Z', false], ['live', null, true]]) {
    const { client } = fakeSupabase({ change_requests: [request({ dismissed_at: dismissed })] });
    const cloud = cloudWith(client);
    const host = memoryHost();
    cloud.attach(host);
    await cloud._test.pullAll('owner');
    const restored = host.put.filter((p) => p.store === 'transactions');
    assert.equal(restored.length > 0, expectRestored, `${label} request`);
    if (expectRestored) assert.equal(restored[0].record.approvalStatus, 'pending');
  }
});

test('company totals come from the server so internal transfers are netted once', async () => {
  const { client, log } = fakeSupabase({}, { admin_ledger_totals: { received: 1000, expenses: 200, transferred: 0 } });
  const cloud = cloudWith(client);
  cloud.attach(memoryHost());
  const totals = await cloud.companyTotals();
  assert.deepEqual(log.rpc.map((call) => call.name), ['admin_ledger_totals']);
  assert.deepEqual({ ...totals }, { received: 1000, expense: 200, transfer: 0 });
});

async function resetLink(window) {
  let request;
  const client = { auth: { onAuthStateChange() {}, resetPasswordForEmail: async (email, options) => { request = { email, options }; return { error: null }; } } };
  const cloud = cloudWith(client, window.config, window.extra);
  await cloud.resetPassword('staff@example.test');
  return request;
}

test('password reset from the Android app links to the public web address', async () => {
  const request = await resetLink({
    config: { webAppUrl: 'https://wofl.example/app/' },
    extra: { location: { origin: 'https://appassets.wofl.local', pathname: '/index.html', hostname: 'appassets.wofl.local' }, Android: {} }
  });
  const link = new URL(request.options.redirectTo);
  assert.equal(link.origin + link.pathname, 'https://wofl.example/app/');
  assert.equal(link.searchParams.get('password_recovery'), '1');
});

test('password reset from the Android app refuses to send a link that cannot open', async () => {
  await assert.rejects(resetLink({
    config: {},
    extra: { location: { origin: 'https://appassets.wofl.local', pathname: '/index.html', hostname: 'appassets.wofl.local' }, Android: {} }
  }), /webAppUrl/);
});

test('password reset in a normal browser still uses the page address', async () => {
  const request = await resetLink({
    config: { webAppUrl: 'https://wofl.example/app/' },
    extra: { location: { origin: 'https://site.example', pathname: '/wofl/index.html', hostname: 'site.example' } }
  });
  assert.equal(request.options.redirectTo, 'https://site.example/wofl/index.html?password_recovery=1');
});
