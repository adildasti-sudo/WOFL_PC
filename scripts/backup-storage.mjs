import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

const base = String(process.env.SUPABASE_URL || '').replace(/\/$/, '');
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
const bucket = process.env.SUPABASE_STORAGE_BUCKET || 'receipts';
const out = process.argv[2] || 'storage-backup';
if (!base || !key) throw new Error('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required');
const headers = { Authorization: `Bearer ${key}`, apikey: key };
const api = `${base}/storage/v1`;
const json = async (url, options = {}) => {
  const response = await fetch(url, { ...options, headers: { ...headers, ...(options.headers || {}) } });
  if (!response.ok) throw new Error(`${response.status} ${response.statusText}: ${await response.text()}`);
  return response.json();
};
const objects = [];
async function walk(prefix = '') {
  const rows = await json(`${api}/object/list/${encodeURIComponent(bucket)}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ prefix, limit: 1000, offset: 0, sortBy: { column: 'name', order: 'asc' } })
  });
  for (const row of rows) {
    const name = prefix ? `${prefix.replace(/\/$/, '')}/${row.name}` : row.name;
    if (row.id) objects.push({ name, id: row.id, metadata: row.metadata || null });
    else await walk(name);
  }
}
await mkdir(out, { recursive: true });
await walk('');
const manifest = { format: 'wofl-storage-backup', exported_at: new Date().toISOString(), bucket, files: [] };
for (const object of objects) {
  const response = await fetch(`${api}/object/${encodeURIComponent(bucket)}/${object.name.split('/').map(encodeURIComponent).join('/')}`, { headers });
  if (!response.ok) throw new Error(`Could not download ${object.name}: ${response.status}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  const target = path.join(out, object.name);
  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(target, bytes);
  manifest.files.push({ name: object.name, bytes: bytes.length, id: object.id, metadata: object.metadata });
}
await writeFile(path.join(out, 'manifest.json'), JSON.stringify(manifest, null, 2));
console.log(`Backed up ${manifest.files.length} storage object(s) from ${bucket}.`);
