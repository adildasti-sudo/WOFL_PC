/* On-screen report: every entry with receipt thumbnails. Tap an entry to open it, tap a photo to enlarge. */
(function () {
  const view = document.getElementById('view-reports');
  const box = document.createElement('div');
  view.insertBefore(box, view.querySelector('.export-actions'));
  const el = (tag, parent, text, css) => { const e = document.createElement(tag); if (text) e.textContent = text; if (css) e.style.cssText = css; parent.appendChild(e); return e; };

  function zoom(sources) {
    const over = el('div', document.body, '', 'position:fixed;inset:0;z-index:999;background:#000e;overflow:auto;padding:56px 8px 24px;text-align:center');
    el('button', over, '✕ Close', 'position:fixed;top:calc(10px + env(safe-area-inset-top,0px));right:12px;padding:8px 14px').onclick = () => over.remove();
    sources.forEach((src) => { const img = el('img', over, '', 'max-width:100%;margin-bottom:8px'); img.src = src; img.onclick = () => { img.style.maxWidth = img.style.maxWidth === 'none' ? '100%' : 'none'; }; });
  }

  async function openPdf(att) {
    try {
      showToast('Opening PDF…');
      await Cloud.hydrate([att]);
      const pages = await renderPdfBillPages({ ...att, dataUrl: attachmentDataUrl(att) });
      zoom(pages.map((p) => p.dataUrl));
    } catch (_) { showToast('Could not open this PDF. Check your connection.'); }
  }

  const lazy = new IntersectionObserver((seen) => seen.forEach(async (s) => {
    if (!s.isIntersecting) return;
    lazy.unobserve(s.target);
    const img = s.target;
    try { img.src = img.att.dataUrl || await Cloud.imageUrl(img.att); } catch (_) { img.alt = 'Offline'; }
  }));

  function draw() {
    lazy.disconnect();
    box.textContent = '';
    const statement = woflLedger();
    const total = (label, value) => { const r = el('div', box, '', 'display:flex;justify-content:space-between;gap:10px;padding:10px 12px;font-weight:700'); el('span', r, label); el('span', r, formatMoney(value), 'white-space:nowrap'); };
    total('Opening balance', statement.opening);
    statement.rows.forEach(({ t, moneyIn, moneyOut, balance }) => {
      const card = el('div', box, '', 'background:var(--card);border:1px solid var(--border);border-radius:var(--radius-sm);padding:12px;margin-bottom:8px;cursor:pointer');
      card.onclick = () => openTransactionModal(t.id);
      const top = el('div', card, '', 'display:flex;justify-content:space-between;gap:10px');
      el('strong', top, entryTitle(t));
      el('div', card, [formatDate(t.date), t.type, ...(window.woflSplit(t).length > 1 ? [window.woflSplitText(t)] : [t.category, t.subcategory]), t.approvalIsNew && ['pending', 'needs_changes'].includes(t.approvalStatus) && 'Unconfirmed', t.employeeName, t.recordedBy && `by ${t.recordedBy}`].filter(Boolean).join(' · '), 'font-size:12px;color:var(--espresso-soft)');
      if (t.notes) el('div', card, t.notes, 'font-size:13px;margin-top:4px');
      const money = el('div', card, '', 'display:flex;flex-wrap:wrap;justify-content:space-between;gap:4px 10px;margin-top:8px;padding-top:8px;border-top:1px solid var(--border);font-size:13px;font-variant-numeric:tabular-nums');
      el('span', money, moneyIn ? `In (Dr) ${formatMoney(moneyIn)}` : moneyOut ? `Out (Cr) ${formatMoney(moneyOut)}` : 'Not counted', `color:var(${moneyIn ? '--pine' : moneyOut ? '--clay' : '--espresso-soft'})`);
      el('strong', money, `Balance ${formatMoney(balance)}`);
      const files = exportableAttachments(t);
      if (!files.length) return;
      const row = el('div', card, '', 'display:flex;flex-wrap:wrap;gap:8px;margin-top:8px');
      files.forEach((att) => {
        const css = 'width:64px;height:64px;object-fit:cover;border:1px solid var(--border);border-radius:8px';
        if (attachmentIsImage(att)) {
          const img = el('img', row, '', css);
          img.att = att; img.alt = 'Receipt'; lazy.observe(img);
          img.onclick = (e) => { e.stopPropagation(); if (img.src) zoom([img.src]); };
        } else {
          el('button', row, 'PDF', css).onclick = (e) => { e.stopPropagation(); openPdf(att); };
        }
      });
    });
    total('Total in (Dr)', statement.totalIn);
    total('Total out (Cr)', statement.totalOut);
    total('Closing balance', statement.closing);
  }

  const base = renderReports;
  renderReports = function () { base(); draw(); };
})();
