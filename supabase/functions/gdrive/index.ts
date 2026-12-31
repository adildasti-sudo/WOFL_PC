// Passes signed documents to and from the "WOFL Signed" folder in Google Drive. Nothing is stored in Supabase.
// Secrets: GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REFRESH_TOKEN (set by tools/google-drive-login.mjs)
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
const env = (k: string) => Deno.env.get(k)!, FOLDER = 'application/vnd.google-apps.folder', API = 'https://www.googleapis.com/drive/v3/files';
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
const read = async (r: Response) => { const d = await r.json(); if (!r.ok) throw new Error(d.error?.message || 'Google Drive error'); return d; };

// the scope (drive.file) only reaches files this app created
async function drive() {
  const t = await (await fetch('https://oauth2.googleapis.com/token', { method: 'POST', body: new URLSearchParams({ grant_type: 'refresh_token',
    client_id: env('GOOGLE_CLIENT_ID'), client_secret: env('GOOGLE_CLIENT_SECRET'), refresh_token: env('GOOGLE_REFRESH_TOKEN') }) })).json();
  if (!t.access_token) throw new Error('Google sign-in failed: ' + (t.error_description || t.error));
  return (url: string, init: RequestInit = {}) => fetch(url, { ...init, headers: { ...init.headers, Authorization: `Bearer ${t.access_token}` } });
}
type Call = Awaited<ReturnType<typeof drive>>;
const find = async (call: Call, q: string) => (await read(await call(`${API}?${new URLSearchParams({ q: q + ' and trashed=false', fields: 'files(id,name,modifiedTime)', orderBy: 'modifiedTime desc', pageSize: '200' })}`))).files;
async function folder(call: Call, name: string, parent = 'root') {
  const [had] = await find(call, `name='${name}' and mimeType='${FOLDER}' and '${parent}' in parents`);
  if (had) return had.id;
  return (await read(await call(API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, mimeType: FOLDER, parents: [parent] }) }))).id;
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const sb = createClient(env('SUPABASE_URL'), env('SUPABASE_ANON_KEY'), { global: { headers: { Authorization: req.headers.get('Authorization') || '' } } });
    const { data: admin } = await sb.rpc('is_cashdesk_admin');
    if (admin !== true) return json({ error: 'Sign in as a Cash Desk admin.' }, 403);
    const q = new URL(req.url).searchParams, call = await drive();

    const save = q.get('save');
    if (save) {
      const m = /^(\d{4}-\d\d)\/([^\\/:*?"<>|]+\.pdf)$/i.exec(save);
      if (!m) return json({ error: 'Bad file name.' }, 400);
      const parent = await folder(call, m[1], await folder(call, 'WOFL Signed'));
      // two steps, so large scans are accepted
      const start = await call('https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=name',
        { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: m[2], parents: [parent] }) });
      if (!start.ok) await read(start);
      const d = await read(await fetch(start.headers.get('Location')!, { method: 'PUT', headers: { 'Content-Type': 'application/pdf' }, body: await req.arrayBuffer() }));
      return json({ name: d.name });
    }
    const id = q.get('get');
    if (id) {
      const file = await call(`${API}/${encodeURIComponent(id)}?alt=media`);
      if (!file.ok) await read(file);
      return new Response(file.body, { headers: { ...cors, 'Content-Type': 'application/octet-stream' } });
    }
    const files = await find(call, `mimeType='application/pdf'`);
    return json({ files: files.map((f: any) => ({ id: f.id, name: f.name, day: f.modifiedTime })) });
  } catch (e) { return json({ error: (e as Error).message }, 500); }
});
