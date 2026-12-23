const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'assets', 'www', 'cloud.js'), 'utf8');

// A phone: in-memory stores, and a server that publishes whatever `server.data` holds.
function phone(employees, transactions = []) {
  const server = { data: null };
  const stores = { employees, transactions, settings: [], meta: [] };
  let next = 100;
  const window = {
    WOFL_CLOUD: { url: 'https://example.invalid', anonKey: 'test-key' },
    supabase: { createClient: () => ({ auth: { onAuthStateChange() {} }, rpc: async () => ({ data: server.data }) }) }
  };
  vm.runInNewContext(source, { window, Blob, Uint8Array, atob });
  const key = (name) => (name === 'meta' ? 'key' : 'id');
  window.Cloud.attach({
    dbGet: async (s, id) => stores[s].find((x) => x[key(s)] === id),
    dbGetAll: async (s) => stores[s].map((x) => ({ ...x })),
    dbPut: async (s, row) => {
      const value = { ...row, [key(s)]: row[key(s)] ?? next++ };
      const i = stores[s].findIndex((x) => x[key(s)] === value[key(s)]);
      if (i < 0) stores[s].push(value); else stores[s][i] = value;
    },
    dbDelete: async (s, id) => { stores[s] = stores[s].filter((x) => x[key(s)] !== id); }
  });
  return { stores, server, pull: window.Cloud._test.pullCompany };
}
const member = (uid, name) => ({ uid, name, role: '', registered: true });

test('the admin phone gains every registered user and keeps its own list', async () => {
  const p = phone([{ id: 1, uid: 'mine', name: 'Driver Ali' }]);
  p.server.data = { updated_at: '1', team: [member('u1', 'Sara'), member('u2', 'Sara')], categories: [{ name: 'Fuel', subcategories: [] }] };
  await p.pull(true);
  assert.deepEqual(p.stores.employees.map((e) => e.name), ['Driver Ali', 'Sara', 'Sara']);
  assert.equal(p.stores.settings.length, 0, 'the admin\'s own categories are left alone');

  p.server.data = { updated_at: '2', team: [member('u1', 'Sara')] };
  await p.pull(true);
  assert.deepEqual(p.stores.employees.map((e) => e.uid), ['mine', 'u1']);
});

test('a removed user with past transfers stays in history but leaves the Team tab', async () => {
  const p = phone([], [{ id: 1, employeeId: 100 }]);
  p.server.data = { updated_at: '1', team: [member('u1', 'Sara')] };
  await p.pull(false);
  p.server.data = { updated_at: '2', team: [] };
  await p.pull(false);
  assert.deepEqual(p.stores.employees.map((e) => [e.name, e.registered]), [['Sara', false]]);
});
