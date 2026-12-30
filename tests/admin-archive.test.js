const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'assets', 'www', 'admin.js'), 'utf8');
const tick = () => new Promise((resolve) => setTimeout(resolve, 30));

function element() {
  const el = {
    children: [], handlers: {}, dataset: {}, style: {}, textContent: '', innerHTML: '', value: '', checked: false,
    classList: { add() {}, remove() {}, toggle() {} },
    addEventListener(type, fn) { el.handlers[type] = fn; },
    appendChild(child) { el.children.push(child); return child; },
    append(...kids) { el.children.push(...kids); },
    setAttribute() {}, querySelector: () => element(), querySelectorAll: () => [], click() {}, remove() {}, focus() {}
  };
  return el;
}

// Two entries with a receipt each. `gone` is missing from storage; `fail` names the step to break.
async function openArchive({ gone = [], fail = {}, store = new Map() } = {}) {
  const calls = [];
  const elements = new Map();
  const $ = (id) => { if (!elements.has(id)) elements.set(id, element()); return elements.get(id); };
  const rows = [1, 2].map((n) => ({ user_id: 'u', uid: `t${n}`, txn_date: '2026-10-05', type: 'expense', amount: 5,
    attachments: [{ id: `r${n}`, path: `u/t${n}/r${n}.jpg`, mime: 'image/jpeg' }] }));
  const data = { profiles: { is_admin: true, approved: true }, receipt_usage: [{ month: '2026-10-01', files: 2, bytes: 2 }], transactions: rows };
  const query = (table) => {
    let single = false;
    const q = new Proxy({}, { get(_, key) {
      if (key === 'then') return (done) => done({ data: table === 'profiles' ? (single ? data.profiles : []) : data[table] || [], error: null, count: 0 });
      if (key === 'maybeSingle' || key === 'single') return () => { single = true; return q; };
      return () => q;
    } });
    return q;
  };
  const storage = {
    download: async (p) => (gone.includes(p) ? { data: null, error: { message: 'Object not found' } }
      : { data: { arrayBuffer: async () => new ArrayBuffer(1) }, error: null }),
    list: async (folder) => ({ data: gone.some((p) => p.startsWith(`${folder}/`)) ? [] : [{ name: `${folder.split('/')[1].replace('t', 'r')}.jpg` }], error: null }),
    remove: async (paths) => { if (fail.remove) return { error: new Error('offline') }; calls.push(['remove', [...paths]]); return { error: null }; }
  };
  const sb = {
    auth: { getSession: async () => ({ data: { session: {} } }), getUser: async () => ({ data: { user: { id: 'a' } } }), onAuthStateChange() {} },
    from: query,
    rpc: async (name, args) => {
      if (name !== 'archive_transaction_receipts') return { data: {}, error: null };
      if (fail.mark === args.p_uid) return { error: new Error('refused') };
      calls.push(['mark', args.p_uid]); return { error: null };
    },
    storage: { from: () => storage }
  };
  const context = {
    window: { WOFL_CLOUD: { url: 'x', anonKey: 'y' }, supabase: { createClient: () => sb }, addEventListener() {}, matchMedia: () => ({ matches: false, addEventListener() {} }) },
    document: { getElementById: $, createElement: element, querySelector: () => element(), querySelectorAll: () => [], addEventListener() {}, body: element(), documentElement: element() },
    localStorage: { getItem: (k) => store.get(k) || null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) },
    woflExportButtons: () => element(),
    XLSX: { utils: { book_new: () => ({}), aoa_to_sheet: () => ({}), book_append_sheet() {} }, write: () => new ArrayBuffer(1) },
    Blob, Uint8Array, Uint32Array, DataView, TextEncoder, setTimeout: (fn, ms) => setTimeout(fn, ms).unref(), clearTimeout,
    URL: { createObjectURL: () => 'blob:x', revokeObjectURL() {} }, console, navigator: { onLine: true }, location: { hash: '' }
  };
  // The browser loads XLSX lazily; provide the same loader contract in this VM.
  context.window.woflLoadXlsx = async () => context.XLSX;
  vm.runInNewContext(source, context);
  await tick();
  return { calls, $, store,
    async prepare() { await $('admMonthRows').children[0].children[3].children[0].onclick(); },
    async confirm() { $('admSavedConfirm').checked = true; await $('admDeleteBtn').handlers.click(); } };
}

test('entries are marked before any receipt file is removed', async () => {
  const page = await openArchive();
  await page.prepare();
  await page.confirm();
  assert.deepEqual(page.calls.map((c) => c[0]), ['mark', 'mark', 'remove']);
});

test('a refused entry keeps its file', async () => {
  const page = await openArchive({ fail: { mark: 't2' } });
  await page.prepare();
  await page.confirm();
  assert.equal(page.calls.some((c) => c[0] === 'remove'), false);
  assert.match(page.$('admArchiveLog').textContent, /Stopped/);
});

test('an interrupted removal finishes at the next sign-in', async () => {
  const first = await openArchive({ fail: { remove: true } });
  await first.prepare();
  await first.confirm();
  const second = await openArchive({ store: first.store });
  assert.deepEqual(second.calls, [['remove', ['u/t1/r1.jpg', 'u/t2/r2.jpg']]]);
});

test('a file that is already gone does not block the month', async () => {
  const page = await openArchive({ gone: ['u/t1/r1.jpg'] });
  await page.prepare();
  assert.match(page.$('admArchiveLog').textContent, /already missing/);
  await page.confirm();
  assert.equal(page.calls.filter((c) => c[0] === 'mark').length, 2);
});
