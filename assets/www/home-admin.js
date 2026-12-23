/* Home screen by role: admins see company totals; staff can't edit the shared team or categories */
(function () {
  const css = document.createElement('style');
  css.textContent = 'body.is-staff #btnAddEmployee, body.is-staff #btnAddCategory, body.is-staff #btnDeleteEmp, body.is-staff #btnDeleteCategoryItem { display: none !important; }';
  document.head.appendChild(css);
  const card = document.createElement('div');
  card.className = 'report-preview hidden';
  card.style.cursor = 'pointer';
  card.onclick = () => { window.location.href = './admin.html'; };
  document.getElementById('view-dashboard').prepend(card);
  let last = '';
  Cloud.onStatus(async (st) => {
    document.body.classList.toggle('is-staff', !!st.signedIn && !st.isAdmin);
    card.classList.toggle('hidden', !st.isAdmin);
    const key = `${st.isAdmin}|${st.lastSyncAt}`;
    if (!st.isAdmin || key === last) return;
    last = key;
    try {
      const c = await Cloud.companyTotals();
      card.textContent = '';
      [['All users: cash received', c.received], ['Total expenses', c.expense], ['Transferred out', c.transfer], ['Unconfirmed expenses', c.unconfirmed], ['Company balance', c.received - c.expense - c.transfer - c.unconfirmed]].forEach(([label, value]) => {
        const row = card.appendChild(document.createElement('div'));
        row.className = 'report-preview-row';
        row.appendChild(document.createElement('span')).textContent = label;
        row.appendChild(document.createElement('strong')).textContent = formatMoney(value);
      });
    } catch (_) { last = ''; }
  });
})();
