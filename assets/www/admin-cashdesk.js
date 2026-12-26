/* Admin: Cash Desk opens as its own full page, with its own database and sign-in. */
(function () {
  document.querySelectorAll('[data-cashdesk]').forEach(b => b.addEventListener('click', () => { location.href = './desk/index.html'; }));

  // Usage of the Cash Desk project on Home, read with the sign-in Cash Desk saved on this device.
  const $ = id => document.getElementById(id), MB = 1048576;
  const cfg = window.CASHDESK_CLOUD;
  const sb = cfg && window.supabase && window.supabase.createClient(cfg.url, cfg.anonKey, { auth: { storageKey: 'wofl-cashdesk-auth', detectSessionInUrl: false } });
  const size = b => `${(b / MB).toFixed(b < 10 * MB ? 1 : 0)} MB`;
  function meter(prefix, used, limit, note) {
    const pct = used === null ? 0 : Math.min(100, (used / limit) * 100);
    $(`${prefix}Text`).textContent = used === null ? '—' : `${size(used)} of ${size(limit)} (${pct.toFixed(0)}%)`;
    const fill = $(`${prefix}Fill`);
    fill.style.width = `${Math.max(pct, used ? 1 : 0)}%`;
    fill.className = `meter-fill${pct >= 90 ? ' bad' : pct >= 70 ? ' warn' : ''}`;
    $(`${prefix}Note`).textContent = note || '';
  }
  function blank(message) {
    meter('mCdStorage', null, 0);
    meter('mCdDb', null, 0);
    $('mCdCounts').textContent = message;
  }
  async function load() {
    if (!sb) return blank('Cash Desk is not set up.');
    try {
      const { data: auth } = await sb.auth.getSession();
      if (!auth.session) return blank('Open Cash Desk and sign in once to see its usage here.');
      const { data, error } = await sb.rpc('cashdesk_stats');
      if (error) return blank(error.code === 'PGRST202' ? 'Run cashdesk-db/app14.sql in the Cash Desk project to show its usage.' : `Could not load Cash Desk usage: ${error.message}`);
      meter('mCdStorage', data.storage_bytes, 1024 * MB, `${data.storage_files} file${data.storage_files === 1 ? '' : 's'} stored.`);
      meter('mCdDb', data.db_bytes, 500 * MB, 'Includes Supabase\u2019s own system tables.');
      $('mCdCounts').textContent = `${data.entries} entries \u00b7 ${data.users} Cash Desk user${data.users === 1 ? '' : 's'}`;
    } catch (e) { blank(`Could not load Cash Desk usage: ${e.message}`); }
  }
  load();
  // Coming back from Cash Desk can restore this page without reloading it.
  addEventListener('pageshow', e => { if (e.persisted) load(); });

  // Signing out of Admin also closes Cash Desk on this device.
  document.getElementById('admSignOut').addEventListener('click', () => {
    try { localStorage.removeItem('wofl-cashdesk-auth'); } catch (_) {}
    blank('Open Cash Desk and sign in once to see its usage here.');
  });
})();
