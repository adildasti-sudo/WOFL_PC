/* Back button, notices, cash count, history search, VAT report and PIN settings. */
(() => {
  const $ = (id) => document.getElementById(id);
  const make = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstChild; };
  const node = (tag, text, cls) => Object.assign(document.createElement(tag), { textContent: text, className: cls || '' });
  const line = (label, value) => { const r = node('div', '', 'report-preview-row'); r.append(node('span', label), node('strong', value)); return r; };
  const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch (_) { return d; } };
  const save = (k, v) => localStorage.setItem(k, JSON.stringify(v));

  // ---- Android / browser Back: close the open form, otherwise go Home
  let armed = false, skip = false;
  const openSheets = () => [...document.querySelectorAll('.sheet:not(.hidden)')];
  const sync = () => {
    const needed = !$('mainApp').classList.contains('hidden') && (openSheets().length > 0 || state.currentView !== 'dashboard');
    if (needed && !armed) { history.pushState({ wofl: 1 }, ''); armed = true; }
    else if (!needed && armed) { armed = false; skip = true; history.back(); }
  };
  addEventListener('popstate', () => {
    if (skip) { skip = false; sync(); return; }
    armed = false;
    if (openSheets().length) openSheets().forEach((s) => hideSheet(s.id)); else navigateTo('dashboard');
    sync();
  });
  new MutationObserver(sync).observe(document.body, { subtree: true, attributes: true, attributeFilter: ['class'] });

  // ---- History search
  const search = make('<div class="field"><input id="historySearch" type="search" placeholder="Search vendor, amount or invoice number" aria-label="Search entries"></div>');
  $('typeFilters').before(search);
  window.historyMatch = (t) => {
    const q = $('historySearch').value.trim().toLowerCase().replace(/,/g, '');
    return !q || [t.vendor, t.invoiceNumber, t.vendorTrn, t.category, t.subcategory, t.employeeName, t.notes, Number(t.amount).toFixed(2)]
      .some((v) => String(v || '').toLowerCase().includes(q));
  };
  $('historySearch').addEventListener('input', () => renderHistory());

  // ---- Notices on Home
  const notices = make('<div id="notices" class="notices" aria-live="polite"></div>');
  $('floatSummary').before(notices);
  const decisions = () => [
    ...state.transactions.filter((t) => ['approved', 'rejected', 'needs_changes'].includes(t.approvalStatus))
      .map((t) => ({ key: `e${t.uid || t.id}:${t.approvalStatus}`, text: `${formatMoney(t.amount)} entry ${t.approvalStatus === 'needs_changes' ? 'was sent back for correction' : `was ${t.approvalStatus}`}` })),
    ...state.reimbursements.filter((c) => ['approved', 'rejected', 'paid'].includes(c.status))
      .map((c) => ({ key: `c${c.uid || c.id}:${c.status}`, text: `${formatMoney(c.amount)} claim was ${c.status}` }))
  ];
  const renderNotices = () => {
    notices.replaceChildren();
    const limit = load('wofl-low-cash', 500), { balance } = computeTotals(state.transactions);
    if (state.transactions.length && balance < limit) notices.append(node('p', `Cash in hand is low: ${formatMoney(balance)}`, 'notice notice-warn'));
    let seen = load('wofl-seen', null);
    if (!seen) { if (!state.transactions.length) return; seen = decisions().map((d) => d.key); save('wofl-seen', seen); }
    decisions().filter((d) => !seen.includes(d.key)).forEach((d) => {
      const n = node('p', d.text, 'notice'), ok = node('button', 'Dismiss', 'linkbtn');
      ok.type = 'button'; ok.onclick = () => { save('wofl-seen', [...load('wofl-seen', []), d.key]); renderNotices(); };
      n.append(ok); notices.append(n);
    });
  };

  // ---- Cash count
  const count = make(`<section class="appearance-zone cash-count"><h3>End-of-day cash count</h3><p>Count the cash you hold. Any difference is recorded.</p>
    <form><div class="field"><label for="countAmount">Cash counted (AED)</label><input id="countAmount" type="number" min="0" step="0.01" required></div>
    <div class="field"><label for="countNote">Note (optional)</label><input id="countNote" maxlength="200"></div>
    <button class="btn btn-secondary btn-block">Save count</button></form><div class="count-log"></div></section>`);
  $('view-dashboard').querySelector('.reimbursement-zone').before(count);
  const renderCounts = async () => {
    const rows = (await dbGet('settings', 'cashCounts'))?.value || [];
    count.querySelector('.count-log').replaceChildren(...rows.slice(0, 5).map((c) => {
      const diff = c.counted - c.expected;
      return line(`${new Date(c.at).toLocaleDateString()}${c.note ? ` · ${c.note}` : ''}`, Math.abs(diff) < 0.005 ? 'Matched' : `${diff > 0 ? 'Over' : 'Short'} ${formatMoney(Math.abs(diff))}`);
    }));
  };
  count.querySelector('form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const rows = (await dbGet('settings', 'cashCounts'))?.value || [];
    rows.unshift({ at: Date.now(), counted: Number($('countAmount').value), expected: computeTotals(state.transactions).balance, note: $('countNote').value.trim() });
    await dbPut('settings', { id: 'cashCounts', value: rows.slice(0, 366) });
    e.target.reset(); renderCounts(); showToast('Cash count saved');
  });

  // ---- VAT by vendor and accounting CSV (follows the period chosen on Reports)
  const vat = make('<section class="report-preview"><div></div><button type="button" class="btn btn-secondary btn-block">Download accounting CSV</button></section>');
  $('view-reports').querySelector('.export-actions').before(vat);
  const expenses = () => balanceTransactions(filterByRange(state.transactions, getReportRange())).filter((t) => t.type === 'expense');
  const renderVat = () => {
    const by = new Map();
    expenses().forEach((t) => by.set(t.vendor || 'No vendor', (by.get(t.vendor || 'No vendor') || 0) + Number(t.vatAmount || 0)));
    const rows = [...by].filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
    vat.firstChild.replaceChildren(line('VAT by vendor', formatMoney(rows.reduce((s, [, v]) => s + v, 0))), ...rows.map(([n, v]) => line(n, formatMoney(v))));
  };
  window.woflCsv = (name, rows) => {
    const cell = (v) => { let s = String(v ?? ''); if (typeof v !== 'number' && /^[=+\-@]/.test(s)) s = `'${s}`; return `"${s.replace(/"/g, '""')}"`; };
    const a = node('a', ''); a.download = name;
    a.href = URL.createObjectURL(new Blob(['\ufeff' + rows.map((r) => r.map(cell).join(',')).join('\r\n')], { type: 'text/csv' }));
    a.click();
  };
  vat.querySelector('button').onclick = () => {
    const s = woflLedger();
    woflCsv('wofl-cash-statement.csv', [['Date', 'Details', 'Vendor', 'TRN', 'Invoice', 'Category', 'In (Dr)', 'Out (Cr)', 'Balance', 'VAT', 'Notes'],
      ['', 'Opening balance', '', '', '', '', '', '', s.opening],
      ...s.rows.map(({ t, moneyIn, moneyOut, balance }) => [t.date, entryTitle(t), t.vendor, t.vendorTrn, t.invoiceNumber, t.category, moneyIn || '', moneyOut || '', balance, t.vatAmount ?? '', t.notes])]);
  };

  // ---- PIN and low-cash settings on the profile screen
  const prefs = make(`<section class="appearance-zone"><h3>App lock and alerts</h3><p></p>
    <div class="field"><label for="pinNew">PIN (4 to 6 digits)</label><input id="pinNew" type="password" inputmode="numeric" maxlength="6" autocomplete="off"></div>
    <button type="button" class="btn btn-secondary btn-block"></button>
    <div class="field low-cash"><label for="lowCash">Warn when cash is below (AED)</label><input id="lowCash" type="number" min="0"></div></section>`);
  $('profileForm').after(prefs);
  const [status, button] = [prefs.querySelector('p'), prefs.querySelector('button')];
  const renderPin = () => {
    status.textContent = woflPin.isSet() ? 'PIN lock is on. Enter your PIN to turn it off.' : 'Set a PIN to lock the app on this device.';
    button.textContent = woflPin.isSet() ? 'Turn off PIN' : 'Turn on PIN';
    $('lowCash').value = load('wofl-low-cash', 500);
  };
  button.onclick = async () => {
    const pin = $('pinNew').value;
    if (!/^\d{4,6}$/.test(pin)) return showToast('Enter 4 to 6 digits');
    if (!woflPin.isSet()) await woflPin.set(pin); else if (!await woflPin.remove(pin)) return showToast('Wrong PIN');
    $('pinNew').value = ''; renderPin();
  };
  $('lowCash').addEventListener('change', (e) => save('wofl-low-cash', Number(e.target.value) || 0));

  // ---- Refresh with the existing screens
  const after = (original, extra) => function (...args) { const out = original.apply(this, args); extra(); return out; };
  renderDashboard = after(renderDashboard, () => { renderNotices(); renderCounts(); });
  renderReports = after(renderReports, renderVat);
  renderProfile = after(renderProfile, renderPin);
})();
