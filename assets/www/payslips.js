/* Staff: payslips sent to this account, on the Profile screen. */
(function () {
  const host = document.getElementById('view-profile'), P = window.WoflPayslip;
  if (!host || !P) return;
  const box = document.createElement('section');
  box.className = 'ps-mine'; box.hidden = true;
  host.prepend(box);
  async function load() {
    const sb = window.woflClient && window.woflClient();
    let session = null, list = [];
    try { session = sb && (await sb.auth.getSession()).data.session; } catch (_) { /* signed out */ }
    if (!session) { box.hidden = true; box.textContent = ''; return; }
    const key = `wofl-payslips-${session.user.id}`;
    const { data, error } = await sb.from('payslips').select('*').eq('recipient', session.user.id).not('published_at', 'is', null).order('period', { ascending: false }).limit(36);
    try { if (error) list = JSON.parse(localStorage.getItem(key) || '[]'); else localStorage.setItem(key, JSON.stringify(list = data)); } catch (_) { list = data || []; }
    box.hidden = !list.length;
    box.textContent = '';
    box.append(Object.assign(document.createElement('h2'), { textContent: 'My payslips' }));
    list.forEach((s) => {
      const row = document.createElement('div'), label = document.createElement('span');
      row.className = 'ps-mine-row';
      // The admin may send someone else's slip to this account, so the name is shown.
      label.append(Object.assign(document.createElement('strong'), { textContent: P.month(s.period) }), Object.assign(document.createElement('small'), { textContent: `${s.employee_name}, AED ${P.money(s.net)}` }));
      row.append(label);
      [['PDF', P.download], ['Share', P.share]].forEach(([name, run]) => row.append(Object.assign(document.createElement('button'), { type: 'button', className: 'btn btn-small btn-secondary', textContent: name, onclick: () => run(s) })));
      box.append(row);
    });
  }
  // Refresh whenever the Profile screen is shown, and after sign-in or sign-out.
  new MutationObserver(() => { if (!host.classList.contains('hidden')) load(); }).observe(host, { attributes: true, attributeFilter: ['class'] });
  if (window.Cloud && window.Cloud.onStatus) { let was = null; window.Cloud.onStatus((s) => { if (!!s.signedIn !== was) { was = !!s.signedIn; setTimeout(load, 0); } }); }
  setTimeout(load, 1500);
})();
