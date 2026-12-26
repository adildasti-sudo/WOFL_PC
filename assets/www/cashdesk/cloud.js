// Sign-in, private data download and shared edits (Cash Desk's own Supabase project)
(async () => {
  const cfg = window.CASHDESK_CLOUD, $ = id => document.getElementById(id), gate = $('gate');
  const say = t => { gate.hidden = false; $('msg').textContent = t; };
  if (!cfg.url.startsWith('http')) return say('Set url and anonKey in cashdesk/config.js');
  const sb = supabase.createClient(cfg.url, cfg.anonKey, { auth: { storageKey: 'wofl-cashdesk-auth', detectSessionInUrl: false } });
  const ok = ({ data, error }) => { if (error) throw error; return data; };

  WOFL.persist = async changes => {
    const t = sb.from('cashdesk_edits');
    if (!changes) return ok(await t.delete().neq('key', ''));
    const rows = Object.entries(changes).map(([key, value]) => ({ key, value }));
    if (rows.length) ok(await t.upsert(rows));
  };

  async function open() {
    const { session } = ok(await sb.auth.getSession());
    if (!session) return say('');
    if (!ok(await sb.from('cashdesk_admins').select('user_id')).length) {
      await sb.auth.signOut();
      return say('This account has no Cash Desk access.');
    }
    say('Loading workbook…');
    const file = ok(await sb.storage.from('cashdesk').download('cashdesk-bundle.json'));
    const b = JSON.parse(await file.text());
    Object.assign(WOFL, { data: b.data, styles: b.styles, packed: b.packed });
    const edits = {};
    for (let from = 0; ; from += 1000) {
      const rows = ok(await sb.from('cashdesk_edits').select('key,value').order('key').range(from, from + 999));
      rows.forEach(r => { edits[r.key] = r.value; });
      if (rows.length < 1000) break;
    }
    WOFL.setEdits(edits);
    if (Object.keys(edits).length) await WOFL.ready();
    gate.hidden = true;
    WOFL.start();
  }
  const run = () => open().catch(e => say(e.message));
  gate.onsubmit = async e => {
    e.preventDefault();
    say('Signing in…');
    const { error } = await sb.auth.signInWithPassword({ email: $('email').value.trim(), password: $('pass').value });
    if (error) return say(error.message);
    run();
  };
  run();
})();
