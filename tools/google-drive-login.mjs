// Run once: node tools/google-drive-login.mjs <client_secret_....json downloaded from Google>
// Signs in to Google in your browser and stores the three secrets in Supabase. The token is not shown or kept.
import http from 'node:http';
import { readFileSync, writeFileSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';

const key = JSON.parse(readFileSync(process.argv[2], 'utf8')).installed;
if (!key) throw new Error('Create the OAuth client as type "Desktop app".');
const state = randomUUID(), back = 'http://127.0.0.1:53682';
const server = http.createServer(async (req, res) => {
  const q = new URL(req.url, back).searchParams;
  if (q.get('state') !== state) return res.end();
  const t = await (await fetch('https://oauth2.googleapis.com/token', { method: 'POST', body: new URLSearchParams({ code: q.get('code') || '',
    client_id: key.client_id, client_secret: key.client_secret, redirect_uri: back, grant_type: 'authorization_code' }) })).json();
  server.close();
  if (!t.refresh_token) { res.end('Sign-in failed.'); return console.error(t.error_description || 'No token returned.'); }
  res.end('Done. You can close this tab.');
  const file = '.google-secrets.env';
  writeFileSync(file, `GOOGLE_CLIENT_ID=${key.client_id}\nGOOGLE_CLIENT_SECRET=${key.client_secret}\nGOOGLE_REFRESH_TOKEN=${t.refresh_token}\n`);
  try {
    const r = spawnSync(`npx supabase secrets set --env-file ${file} --project-ref acckztsuuhgecmmwqqqg`, { shell: true, stdio: 'inherit' });
    console.log(r.status ? 'Supabase did not save the secrets. Run "npx supabase login" and try again.' : 'Google Drive is connected.');
  } finally { rmSync(file); }
});
server.listen(53682, '127.0.0.1', () => console.log('Open this link and sign in:\n\nhttps://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({
  client_id: key.client_id, redirect_uri: back, response_type: 'code', scope: 'https://www.googleapis.com/auth/drive.file', access_type: 'offline', prompt: 'consent', state })));
