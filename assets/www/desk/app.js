// WOFL ERP Finance Desk: operational finance screens on the shared ERP shell.
(() => {
const main = document.getElementById('main'), cfg = window.CASHDESK_CLOUD;
const sb = supabase.createClient(cfg.url, cfg.anonKey, { auth: { storageKey: 'wofl-cashdesk-auth', detectSessionInUrl: false } });
const h = (tag, props, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.flat()); return e; };
const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
let toastHost;
function toast(message, kind = 'good') {
  toastHost ||= h('div', { className: 'toast-region', role: 'status', ariaLive: 'polite' });
  if (!toastHost.isConnected) document.body.append(toastHost);
  const item = h('div', { className: `toast ${kind}` }, h('span', { className: 'toast-dot', 'aria-hidden': 'true' }), h('span', {}, message));
  toastHost.append(item);
  setTimeout(() => { item.style.opacity = '0'; item.style.transform = 'translateY(6px)'; setTimeout(() => item.remove(), 220); }, 3200);
}
function emptyState(title, detail = '', action, actionLabel = 'Try again') {
  const body = [h('span', { className: 'empty-icon', 'aria-hidden': 'true' }, '◌'), h('strong', {}, title)];
  if (detail) body.push(h('p', {}, detail));
  if (action) body.push(h('button', { type: 'button', onclick: action }, actionLabel));
  return h('div', { className: 'empty-state' }, body);
}
function sparkline(values) {
  const clean = values.map(v => Math.max(0, +v || 0));
  if (!clean.length || !clean.some(Boolean)) return '';
  const max = Math.max(...clean, 1);
  return h('span', { className: 'sparkline', 'aria-hidden': 'true' }, clean.slice(-14).map(v => h('i', { style: `height:${Math.max(12, Math.round(v / max * 100))}%` })));
}
function skeletonShell() {
  return h('div', { className: 'page-content skeleton-shell', 'aria-label': 'Loading Finance Desk', role: 'status' },
    h('div', { className: 'skeleton skeleton-hero' }),
    h('div', { className: 'skeleton-grid' }, ...Array.from({ length: 4 }, () => h('div', { className: 'skeleton' }))),
    h('div', { className: 'skeleton skeleton-table' }));
}
function enhanceEmptyStates(root) {
  root.querySelectorAll('.msg').forEach(el => {
    if (/^(no |nothing |empty|there are no )/i.test(el.textContent.trim())) el.classList.add('empty-state-msg');
  });
}
function toggleAppearance() {
  const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  document.documentElement.dataset.theme = next;
  try { localStorage.setItem('wofl-appearance', next); } catch (_) { /* private mode */ }
  toast(`${next === 'dark' ? 'Dark' : 'Light'} appearance enabled`);
  if (typeof draw === 'function' && setup) draw();
}
function toggleDensity() {
  const compact = document.body.classList.toggle('compact');
  try { localStorage.setItem('wofl-density', compact ? 'compact' : 'comfortable'); } catch (_) { /* private mode */ }
  toast(compact ? 'Compact data view enabled' : 'Comfortable data view enabled');
  if (typeof draw === 'function' && setup) draw();
}
try { if (localStorage.getItem('wofl-density') === 'compact') document.body.classList.add('compact'); } catch (_) { /* private mode */ }
const ok = ({ data, error }) => { if (error) throw error; return data; };
let errorLogBusy = false, errorLogLast = 0;
function reportClientError(error, context) {
  if (errorLogBusy || Date.now() - errorLogLast < 5000) return;
  const message = String(error?.message || error || 'Unknown client error').slice(0, 1000);
  if (!message) return;
  errorLogBusy = true; errorLogLast = Date.now();
  const payload = { p_message: message, p_stack: String(error?.stack || '').slice(0, 6000), p_route: `${location.pathname}${location.hash || ''}`, p_context: { ...(context || {}), tab: document.body?.dataset?.title || '' } };
  sb.schema('core').rpc('log_client_error', payload).catch(() => {}).finally(() => { errorLogBusy = false; });
}
window.addEventListener('error', event => reportClientError(event.error || event.message, { source: 'window.error' }));
window.addEventListener('unhandledrejection', event => reportClientError(event.reason, { source: 'unhandledrejection' }));
const money = n => (+n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const today = () => new Date(Date.now() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
const nice = d => new Date(d + 'T00:00').toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: '2-digit' });
const downloadJson = (name, value) => {
  const blob = new Blob([JSON.stringify(value, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob), a = document.createElement('a');
  a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};
const sum = a => a.reduce((t, x) => t + (+x || 0), 0);
let oweOpen = '', owed, plan, dayPick = '', setup, sales, bank, suppliers, bills, cheques, statements, month = '', channelPick = '', checkAccount = '', report = 'Profit and loss', budget, planMonth = '', planView = 'Summary', calendarView = 'both', tab = 'Home', homePeriod = today().slice(0, 7), homeBranchFilter = '';
let forecastPlanId = '';
let drill = ''; // the Home figure that is opened
let moved = null; // last drag on the Monthly tab, kept for Undo
let erpCore = { loaded: false, error: '', company: null, branches: [], departments: [], roles: [], permissions: [], rolePermissions: [], userRoles: [], userBranches: [], approvalRules: [], approvalRequests: [], attachments: [], clientErrors: [] };
let erpMigration = { loaded: false, error: '', summary: [], exceptions: [], lastRun: null };
let erpLedger = { loaded: false, error: '', accounts: [], periods: [], postingRules: [], taxCodes: [], fixedAssets: [] };
let finAlloc = { loaded: false, error: '', rows: [] };
let erpJournal = { loaded: false, error: '', entries: [], lines: [], trial: [] };
let erpProcurement = { loaded: false, error: '', requests: [], lines: [], prices: [], orders: [], orderLines: [], receipts: [], receiptLines: [], matches: [], bills: [], billLines: [], billMatches: [], payments: [], paymentStatus: [] };
let coreRuleEdit = null;
let erpAccountEdit = null, erpPostingRuleEdit = null;
let erpAttachmentTarget = null;
let procurementPdfImport = { busy: false, error: '', drafts: [] };

// Vendor bills can be dropped directly into Procurement.  PDF.js is already
// bundled with WOFL for document previews, so the import stays client-side and
// the source file never leaves the browser until the user confirms the bill.
let procurementPdfJsPromise = null;
async function procurementPdfJs() {
  if (procurementPdfJsPromise) return procurementPdfJsPromise;
  if (window.pdfjsLib) {
    window.pdfjsLib.GlobalWorkerOptions.workerSrc = new URL('../lib/pdf.classic.worker.min.js', window.location.href).href;
    procurementPdfJsPromise = Promise.resolve(window.pdfjsLib);
  } else {
    procurementPdfJsPromise = import('../lib/pdf.min.mjs').then(pdfjs => {
      pdfjs.GlobalWorkerOptions.workerSrc = new URL('../lib/pdf.worker.min.mjs', window.location.href).href;
      return pdfjs;
    });
  }
  return procurementPdfJsPromise;
}
const procurementPdfNumber = value => {
  const n = Number(String(value || '').replace(/,/g, '').replace(/\s+/g, ''));
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
};
const procurementPdfDate = value => {
  const compact = String(value || '').replace(/[-/]/g, ' ').replace(/(?<=\d)\s+(?=\d)/g, '').replace(/(?<=[A-Za-z])\s+(?=[A-Za-z])/g, '');
  const m = compact.match(/(\d{1,2})\s+([A-Za-z]{3,9})\s+(\d{4})/);
  if (!m) return '';
  const parsed = new Date(`${m[2]} ${m[1]}, ${m[3]} 00:00`);
  return Number.isNaN(parsed.getTime()) ? '' : parsed.toISOString().slice(0, 10);
};
const procurementPdfMoney = (text, pattern) => {
  const m = text.match(pattern);
  return m ? procurementPdfNumber(m[1]) : 0;
};
async function extractProcurementPdfText(file) {
  const pdfjs = await procurementPdfJs();
  const loading = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()), password: /adcb/i.test(file.name) ? '11463464' : undefined, disableRange: true, disableStream: true, useWorkerFetch: false, isEvalSupported: false });
  const pdf = await loading.promise, pages = [];
  try {
    for (let pageNo = 1; pageNo <= pdf.numPages; pageNo += 1) {
      const page = await pdf.getPage(pageNo), content = await page.getTextContent();
      pages.push(content.items.map(item => item.str || '').join(' '));
    }
  } finally { await pdf.destroy(); }
  return pages.join('\n');
}
function parseProcurementBillText(text, file) {
  const normalized = String(text || '').replace(/\u2212/g, '-').replace(/\s*\.\s*(\d{2})/g, '.$1').replace(/[ \t]+/g, ' ');
  const compact = normalized.replace(/\s+/g, ' ');
  if (/abu dhabi commercial bank|\bADCB\b/i.test(compact)) {
    const money = '([0-9][0-9,]*(?:\\.\\s*[0-9]{2})?)';
    const invoice = compact.match(/Tax Invoice Number\s+([A-Z0-9-]+)/i)?.[1] || file.name.replace(/\.pdf$/i, '');
    const vendorTrn = compact.match(/Supplier TRN\s+(\d{15})/i)?.[1] || '';
    const issueDate = procurementPdfDate(compact.match(/Issuance Date\s+([0-9]{1,2}[- ]?[A-Za-z]{3}[- ]?[0-9]{4})/i)?.[1]);
    const billPeriod = compact.match(/Period\s+([0-9]{1,2}[- ]?[A-Za-z]{3}[- ]?[0-9]{4}\s*-\s*[0-9]{1,2}[- ]?[A-Za-z]{3}[- ]?[0-9]{4})/i)?.[1] || '';
    const customerId = compact.match(/Customer ID\s+([0-9]+)/i)?.[1] || '';
    const totalMatch = compact.match(new RegExp('Total\\s+0\\.00\\s+' + money + '\\s+' + money + '\\s+' + money, 'i'));
    const total = totalMatch ? procurementPdfNumber(totalMatch[3]) : 0, vat = totalMatch ? procurementPdfNumber(totalMatch[2]) : 0;
    const adcbLine = (pattern, label) => {
      const match = compact.match(new RegExp(pattern + '.*?\\bAED\\s+' + money + '\\s+' + money + '\\s+' + money + '\\s+' + money, 'i'));
      return match ? { item: `ADCB · Bank charges · ${label}`, description: 'Extracted from ADCB tax invoice', quantity: 1, unit: 'service', unitPrice: procurementPdfNumber(match[2]), vatRate: match[3] ? Math.round(procurementPdfNumber(match[3]) / procurementPdfNumber(match[2]) * 10000) / 100 : 5 } : null;
    };
    const lines = [adcbLine('Commission Account', 'Commission / account credit'), adcbLine('SERVICE CHARGE', 'Business First package fee')].filter(Boolean);
    const net = lines.reduce((n, line) => n + line.unitPrice, 0) || (total ? Math.round((total - vat) * 100) / 100 : 0);
    if (!lines.length && net > 0) lines.push({ item: 'ADCB · Bank charges', description: 'Extracted from ADCB tax invoice', quantity: 1, unit: 'service', unitPrice: net, vatRate: vat ? Math.round(vat / net * 10000) / 100 : 5 });
    return { file, fileName: file.name, vendorName: 'ADCB', vendorTrn, invoice, accountNumber: '', customerId, billPeriod, taxPointDate: issueDate, issueDate: issueDate || today(), dueDate: '', total: total || Math.round((net + vat) * 100) / 100, vat: vat || Math.round(net * 0.05 * 100) / 100, expenseType: 'Bank charges', lines };
  }
  const dewa = books.dewaBill(compact);
  if (dewa) {
    if (!dewa.invoice || !dewa.total || !dewa.lines.length) throw new Error(`${file.name} looks like a DEWA bill but its invoice number or charges could not be read. Enter it by hand.`);
    return { ...dewa, file, fileName: file.name, vendorName: 'DEWA', issueDate: dewa.issueDate || today(), lines: dewa.lines.map(l => ({ ...l, quantity: 1, unit: 'month' })) };
  }
  const money = '([0-9][0-9,]*\\.\\s*[0-9]{2})';
  const invoice = compact.match(/Bill number\s+([A-Z0-9-]+)/i)?.[1] || file.name.replace(/\.pdf$/i, '');
  const accountNumber = compact.match(/Account Number\s+([0-9]{2}\s*-\s*[0-9]+)/i)?.[1] || '';
  const vendorTrn = compact.match(/Emirates Telecommunications Group.*?TRN\s+(\d{15})/i)?.[1] || '';
  const billPeriod = compact.match(/Bill period\s+([0-9]{1,2}\s+[A-Za-z]{3,9}\s+[0-9]{4}\s*-\s*[0-9]{1,2}\s+[A-Za-z]{3,9}\s+[0-9]{4})/i)?.[1] || '';
  const taxPointDate = procurementPdfDate(compact.match(/Tax Point Date:\s*([0-9]{1,2}\s+[A-Za-z]{3,9}\s+[0-9]{4})/i)?.[1]);
  const issueDate = procurementPdfDate(compact.match(/Bill issue date\s+(\d{1,2}\s+[A-Za-z]{3,9}\s+\d{4})/i)?.[1]);
  const dueMatch = compact.match(/P\s*A\s*Y\s*B\s*E\s*F\s*O\s*R\s*E\s+((?:\d\s*){1,2})([A-Za-z](?:\s*[A-Za-z]){2,8})\s+((?:\d\s*){4})/i);
  const dueDate = procurementPdfDate(dueMatch ? `${dueMatch[1]} ${dueMatch[2]} ${dueMatch[3]}` : '');
  const total = procurementPdfMoney(compact, new RegExp('Current month charges \\(including VAT\\)\\s+' + money, 'i'))
    || procurementPdfMoney(compact, new RegExp('Total Amount Due\\s+' + money, 'i'));
  const vat = procurementPdfMoney(compact, new RegExp('VAT on taxable services -Current Period\\s+' + money, 'i'))
    || procurementPdfMoney(compact, new RegExp('VAT on Current Month Charges\\s+' + money + '\\s+' + money + '\\s+' + money, 'i'));
  const chargeLabels = [['Service rentals', /Service rentals\s+/i], ['Usage charges', /Usage charges\s+/i], ['One-time charges', /One-time charges\s+/i], ['Other credits & charges', /Other credits & charges\s+/i]];
  const lines = chargeLabels.map(([label, prefix]) => {
    const match = compact.match(new RegExp(prefix.source + money, prefix.flags));
    return { item: `Etisalat · ${label}`, description: 'Extracted from supplier PDF', quantity: 1, unit: 'service', unitPrice: match ? procurementPdfNumber(match[1]) : 0, vatRate: 5 };
  }).filter(line => line.unitPrice > 0);
  const net = lines.reduce((n, line) => n + line.unitPrice * line.quantity, 0) || Math.max(0, Math.round((total - vat) * 100) / 100);
  if (!lines.length && net > 0) lines.push({ item: 'Etisalat · telecommunications services', description: 'Extracted from supplier PDF', quantity: 1, unit: 'service', unitPrice: net, vatRate: vat ? Math.round(vat / net * 10000) / 100 : 5 });
  return { file, fileName: file.name, vendorName: /etisalat|emirates telecommunications/i.test(compact) ? 'Etisalat' : 'Supplier from PDF', vendorTrn, invoice, accountNumber, billPeriod, taxPointDate, issueDate: issueDate || today(), dueDate, total: total || Math.round((net + vat) * 100) / 100, vat: vat || Math.round(net * 0.05 * 100) / 100, lines };
}
const procurementBranchForAccount = (accountNumber, branchOptions) => {
  const digits = String(accountNumber || '').replace(/\D/g, '');
  const wanted = digits.endsWith('3209616') ? /mudon/i : digits.endsWith('8842101') || digits === '2042063479' ? /(dubai\s*hills|dhm)/i : null;
  return wanted ? branchOptions.find(([id, name]) => id && wanted.test(name))?.[0] || '' : '';
};
const procurementVendorForName = (name, trn = '') => {
  const list = suppliers || [];
  return list.find(v => same(v.name, name))?.id || list.find(v => trn && String(v.trn || '') === String(trn))?.id || (/etisalat/i.test(name) ? list.find(v => /etisalat/i.test(v.name))?.id : /^dewa$/i.test(name) ? list.find(v => /\bdewa\b|dubai electricity/i.test(v.name))?.id : '') || '';
};
async function readProcurementBillPdfs(files) {
  const pdfs = (files || []).filter(file => file && (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)));
  if (!pdfs.length) return;
  procurementPdfImport = { busy: true, error: '', drafts: [] }; tab = 'Procurement'; draw();
  try {
    const branchOptions = [['', 'Company-wide'], ...(erpCore.branches || []).filter(x => x.active).map(x => [x.id, x.name])];
    const defaultExpenseAccount = (erpLedger.accounts || []).find(x => x.active && x.code === 'ERP-610000');
    const etisalatAccount = (erpLedger.accounts || []).find(x => x.active && x.code === 'LEG-91BFDA92E5');
    const drafts = [];
    const errors = [];
    for (const file of pdfs) {
      try {
        if (file.size > 15 * 1024 * 1024) throw new Error(`${file.name} is larger than the 15 MB limit.`);
        const text = await extractProcurementPdfText(file);
        if (!text.trim()) throw new Error(`${file.name} has no selectable text. Drop the original password-protected ADCB PDF, or use a text-based invoice export; image-only PDFs need OCR.`);
        const parsed = parseProcurementBillText(text, file);
        const expenseAccount = /etisalat/i.test(parsed.vendorName) ? etisalatAccount : /adcb/i.test(parsed.vendorName) ? (erpLedger.accounts || []).find(x => x.active && /bank\s*(service\s*)?charges/i.test(`${x.name || ''} ${x.source_category || ''}`)) : defaultExpenseAccount;
        const vendorId = procurementVendorForName(parsed.vendorName, parsed.vendorTrn), category = (suppliers || []).find(v => v.id === vendorId)?.category;
        const accountFor = line => parsed.vendorName === 'DEWA' ? books.dewaAccount(line.kind, erpLedger.accounts, erpProcurement.billLines, category) : expenseAccount?.id || '';
        drafts.push({ ...parsed, vendorId, branchId: procurementBranchForAccount(parsed.accountNumber, branchOptions), lines: parsed.lines.map(line => ({ ...line, accountId: accountFor(line) })) });
      } catch (e) { errors.push(`${file.name}: ${e.message || String(e)}`); }
    }
    procurementPdfImport = { busy: false, error: errors.join(' · '), drafts }; draw();
  } catch (e) { procurementPdfImport = { busy: false, error: e.message || String(e), drafts: [] }; draw(); }
}
async function uploadProcurementBillPdf(bill, draft) {
  const date = draft.issueDate || today(), supplier = String((suppliers || []).find(x => String(x.id) === String(draft.vendorId))?.name || draft.vendorName || 'Unassigned supplier').trim();
  const clean = value => String(value || '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-').replace(/\s+/g, ' ').trim().slice(0, 100) || 'Unassigned supplier';
  const token = `${Date.now()}-${crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2)}`, safeName = draft.file.name.replace(/[^a-zA-Z0-9._-]+/g, '_').slice(-150) || 'invoice.pdf';
  const driveSave = `${encodeURIComponent(clean(supplier))}/${date.slice(0, 4)}/${date.slice(5, 7)}/${encodeURIComponent(`${token}-${safeName}`)}`;
  const response = await sb.functions.invoke(`gdrive?root=${encodeURIComponent('WOFL Documents')}&save=${driveSave}`, { body: draft.file });
  if (response.error) throw new Error(response.error.message || 'Google Drive upload failed.');
  if (!response.data?.id) throw new Error('Google Drive did not return a file id.');
  ok(await sb.schema('core').from('attachments').insert({ entity_schema: 'procurement', entity_table: 'vendor_bills', entity_id: String(bill.id), file_path: `gdrive:${response.data.id}`, file_name: draft.file.name, mime_type: draft.file.type || 'application/pdf', size_bytes: draft.file.size, uploaded_by: me }));
}
async function enterProcurementPdfDraft(draft) {
  const lines = draft.lines.map(line => ({ item_label: String(line.item || '').trim(), description: String(line.description || '').trim(), quantity: +line.quantity, unit: String(line.unit || 'service').trim() || 'service', unit_price: +line.unitPrice, vat_rate: +line.vatRate, account_id: line.accountId || null }));
  if (!draft.vendorId) throw new Error('Choose the supplier before entering this bill.');
  if (!lines.length || lines.some(line => !line.item_label || !(line.quantity > 0) || !(line.unit_price >= 0))) throw new Error('Every extracted line needs an item, positive quantity and non-negative price.');
  if (/adcb/i.test(draft.vendorName) && lines.some(line => !line.account_id)) throw new Error('Select the Bank Charges ERP account for every ADCB line before entering this bill.');
  if (draft.vendorName === 'DEWA' && !draft.savedBillId) {
    if (lines.some(line => !line.account_id)) throw new Error('Choose the ERP account for every DEWA line before entering this bill.');
    const net = lines.map(l => Math.round(l.quantity * l.unit_price * 100) / 100), vat = net.reduce((n, v, i) => n + Math.round(v * lines[i].vat_rate) / 100, 0);
    if (Math.abs(net.reduce((n, v) => n + v, 0) + vat - draft.total) > 0.05 || Math.abs(vat - draft.vat) > 0.05) throw new Error(`Lines do not agree with the DEWA bill (total AED ${money(draft.total)}, VAT AED ${money(draft.vat)}).`);
  }
  let bill = draft.savedBillId ? { id: draft.savedBillId } : null;
  if (!bill) {
    bill = ok(await sb.schema('procurement').rpc('create_vendor_bill_direct', { p_vendor_id: +draft.vendorId, p_branch_id: draft.branchId || null, p_invoice_no: String(draft.invoice || '').trim(), p_invoice_date: draft.issueDate || today(), p_due_date: draft.dueDate || null, p_notes: `${String(draft.notes || '').trim()}${String(draft.notes || '').trim() ? ' · ' : ''}PDF import · ${draft.fileName}`, p_lines: lines }));
    draft.savedBillId = bill.id;
  }
  await uploadProcurementBillPdf(bill, draft);
  return bill;
}
function procurementBillPdfPanel(vendorOptions, branchOptions, accountOptions) {
  const input = h('input', { type: 'file', multiple: true, accept: 'application/pdf,.pdf', hidden: true });
  const choose = () => input.click();
  const zone = h('div', { className: 'procurement-pdf-drop drop', ondragover: e => { e.preventDefault(); zone.classList.add('dragging'); }, ondragleave: () => zone.classList.remove('dragging'), ondrop: e => { e.preventDefault(); zone.classList.remove('dragging'); readProcurementBillPdfs([...e.dataTransfer.files]); } },
    h('span', { className: 'eyebrow' }, 'Invoice capture'), h('b', {}, 'Drop supplier PDF bills here'),
    h('p', {}, 'The PDF is read into a review draft. Nothing is posted or saved until you press Enter bill.'),
    h('div', { className: 'bar' }, h('button', { type: 'button', className: 'main', onclick: choose }, 'Choose PDF bills'), h('span', { className: 'msg' }, 'Original files are linked to Google Drive after confirmation.')), input);
  input.onchange = () => input.files.length && readProcurementBillPdfs([...input.files]);
  const batchStatus = h('span', { className: 'msg', role: 'status' });
  const batchButton = h('button', { type: 'button', className: 'main', hidden: (procurementPdfImport.drafts || []).length < 2 }, 'Enter all reviewed bills');
  batchButton.onclick = async () => {
    const drafts = [...(procurementPdfImport.drafts || [])]; batchButton.disabled = true; batchStatus.textContent = 'Entering reviewed bills…';
    const failures = [];
    for (const draft of drafts) {
      try { await enterProcurementPdfDraft(draft); procurementPdfImport.drafts = procurementPdfImport.drafts.filter(x => x !== draft); }
      catch (e) { failures.push(`${draft.invoice || draft.fileName}: ${e.message || String(e)}`); }
    }
    procurementPdfImport.error = failures.join(' · ');
    if (drafts.length !== failures.length) { await Promise.all([loadProcurement(), loadCore()]); toast(`Entered ${drafts.length - failures.length} reviewed bill${drafts.length - failures.length === 1 ? '' : 's'}.`); }
    draw();
  };
  const body = [h('section', { className: 'procurement-pdf-import card' }, h('div', { className: 'section-heading' }, h('div', {}, h('span', { className: 'eyebrow' }, 'Supplier document intake'), h('h3', {}, 'Enter bills from PDF'), h('p', {}, 'Review extracted data, branch and account coding before creating an approved direct bill.')), h('span', { className: 'status-badge good' }, 'Review first')), zone, h('div', { className: 'bar' }, batchButton, batchStatus))];
  if (procurementPdfImport.busy) body.push(h('div', { className: 'card erp-notice' }, h('b', {}, 'Reading supplier PDF…'), h('p', {}, 'Extracting invoice number, dates, tax, charges and account number.')));
  if (procurementPdfImport.error) body.push(h('p', { className: 'msg', role: 'alert' }, procurementPdfImport.error));
  for (const draft of procurementPdfImport.drafts || []) {
    const [vl, vendor] = coreSelect('Vendor', vendorOptions), [bl, branch] = coreSelect('Branch attribution', branchOptions), [il, invoice] = field('Invoice number'), [dl, invoiceDate] = field('Invoice date', 'date'), [ul, due] = field('Due date', 'date'), [nl, notes] = field('Bill notes');
    vendor.value = draft.vendorId ? String(draft.vendorId) : ''; branch.value = draft.branchId || ''; invoice.value = draft.invoice || ''; invoiceDate.value = draft.issueDate || today(); due.value = draft.dueDate || '';
    const lineBox = h('div', { className: 'procurement-pdf-lines' }), status = h('span', { className: 'msg', role: 'status' });
    const recalc = () => {
      const subtotal = sum(draft.lines.map(x => (+x.quantity || 0) * (+x.unitPrice || 0))), vat = sum(draft.lines.map(x => (+x.quantity || 0) * (+x.unitPrice || 0) * (+x.vatRate || 0) / 100)), total = subtotal + vat;
      const code = id => (erpLedger.accounts || []).find(a => a.id === id)?.code || 'account not chosen';
      summary.textContent = `Prepared AED ${money(total)} · Net AED ${money(subtotal)} · VAT AED ${money(vat)} · Extracted total AED ${money(draft.total)}`;
      posting.textContent = `On Post: ${draft.lines.map(x => `Dr ${code(x.accountId)} ${money((+x.quantity || 0) * (+x.unitPrice || 0))}`).join(' · ')}${vat ? ` · Dr ERP-117000 Input VAT ${money(vat)}` : ''} · Cr ERP-210000 Payables ${money(total)}`;
      summary.className = Math.abs(total - (+draft.total || 0)) > 0.05 ? 'msg procurement-pdf-total warn' : 'msg procurement-pdf-total';
    };
    draft.lines.forEach((line, index) => {
      const [itemLabel, item] = field('Item / service'), [descriptionLabel, description] = field('Description'), [quantityLabel, quantity] = field('Qty', 'number'), [unitLabel, unit] = field('Unit'), [priceLabel, price] = field('Net unit price', 'number'), [vatLabel, vat] = coreSelect('VAT %', [['0', '0%'], ['5', '5%'], ['10', '10%']]), [accountLabel, account] = coreSelect('Posting account', accountOptions);
      setValues([[item, line.item], [description, line.description], [quantity, line.quantity || 1], [unit, line.unit || 'service'], [price, line.unitPrice || 0], [vat, String(line.vatRate ?? 5)], [account, line.accountId || '']]);
      const sync = () => { line.item = item.value; line.description = description.value; line.quantity = +quantity.value || 0; line.unit = unit.value; line.unitPrice = +price.value || 0; line.vatRate = +vat.value || 0; line.accountId = account.value || ''; recalc(); };
      [item, description, quantity, unit, price, vat, account].forEach(control => { control.oninput = sync; control.onchange = sync; });
      lineBox.append(h('div', { className: 'procurement-pdf-line procurement-line-card' }, h('div', { className: 'procurement-line-head' }, h('strong', {}, `Extracted line ${index + 1}`), h('span', { className: 'msg' }, 'Edit any value before entering the bill.')), h('div', { className: 'grid procurement-pdf-line-grid' }, itemLabel, descriptionLabel, quantityLabel, unitLabel, priceLabel, vatLabel, accountLabel)));
    });
    const summary = h('p', { className: 'msg procurement-pdf-total' }), posting = h('p', {}); recalc();
    const addVendor = draft.vendorName === 'DEWA' && !draft.vendorId && h('button', { type: 'button', onclick: async () => {
      addVendor.disabled = true;
      try {
        const rec = { name: 'DEWA', pay_type: 'Credit', category: (erpLedger.accounts || []).find(a => a.id === draft.lines[0]?.accountId)?.name || null, terms_days: 14, trn: draft.vendorTrn || null, not_vat: false, active: true };
        if (!petty) throw new Error('Sign in on the Admin page first. Vendor details are kept in Petty Cash.');
        rec.petty_id = await send(rec);
        const added = ok(await sb.from('cd_suppliers').insert(rec).select('*'))[0];
        suppliers.push(added);
        (procurementPdfImport.drafts || []).filter(d => d.vendorName === 'DEWA' && !d.vendorId).forEach(d => { d.vendorId = String(added.id); });
        vendorOptions.push([String(added.id), added.name]); draw();
      } catch (e) { status.textContent = e.message || String(e); addVendor.disabled = false; }
    } }, 'Add DEWA as vendor');
    const save = h('button', { type: 'submit', className: 'main' }, draft.savedBillId ? 'Retry PDF upload' : 'Enter bill');
    const sourceReference = draft.accountNumber || (draft.customerId ? `Customer ID ${draft.customerId}` : 'not detected');
    const form = h('form', { className: 'procurement-pdf-review card' }, h('div', { className: 'procurement-pdf-review-head' }, h('div', {}, h('span', { className: 'eyebrow' }, 'Extracted supplier bill'), h('h3', {}, draft.fileName), h('p', {}, `Supplier TRN ${draft.vendorTrn || 'not detected'} · ${sourceReference} · ${draft.expenseType ? `Expense type ${draft.expenseType} · ` : ''}Bill period ${draft.billPeriod || 'not detected'}${draft.taxPointDate ? ` · Tax point ${nice(draft.taxPointDate)}` : ''}`)), h('span', { className: 'status-badge ' + (draft.savedBillId ? 'good' : 'warn') }, draft.savedBillId ? 'Bill entered' : 'Needs review')), h('div', { className: 'grid' }, vl, bl, il, dl, ul, nl), lineBox, summary, posting, h('div', { className: 'bar' }, save, addVendor || '', status));
    vendor.onchange = () => { draft.vendorId = vendor.value; };
    branch.onchange = () => { draft.branchId = branch.value; };
    invoice.oninput = () => { draft.invoice = invoice.value; };
    invoiceDate.oninput = () => { draft.issueDate = invoiceDate.value; };
    due.oninput = () => { draft.dueDate = due.value; };
    notes.oninput = () => { draft.notes = notes.value; };
    form.onsubmit = async e => {
      e.preventDefault(); save.disabled = true; status.textContent = draft.savedBillId ? 'Uploading original PDF…' : 'Creating bill and uploading original PDF…';
      try {
        await enterProcurementPdfDraft(draft);
        procurementPdfImport.drafts = procurementPdfImport.drafts.filter(x => x !== draft); toast(`Bill ${draft.invoice} entered and PDF linked to Google Drive.`);
        await Promise.all([loadProcurement(), loadCore()]); draw();
      } catch (e2) { status.textContent = draft.savedBillId ? `Bill entered, but PDF upload failed: ${e2.message || String(e2)}` : e2.message || String(e2); save.disabled = false; }
    };
    body.push(form);
  }
  return body;
}

// Petty Cash project: reuses the admin sign-in made on the Admin page
const pc = window.supabase.createClient(window.WOFL_CLOUD.url, window.WOFL_CLOUD.anonKey, { auth: { storageKey: 'wofl-petty-cash-auth', detectSessionInUrl: false } });
let petty = null, pettyAll = [], pItems = [], uoms = [], pettySpent = null, pettyCashRows = null, pettyProfiles = [], pettyTopups = [], pettyCounts = [], pettyControlError = '', pettyUserId = null, wageData = null, itemEdit = null, uomEdit = null, procurementMasterMode = 'items';
const same = (a, b) => String(a || '').trim().replace(/\s+/g, ' ').toLowerCase() === String(b || '').trim().replace(/\s+/g, ' ').toLowerCase();
const linked = s => (petty || []).find(v => s.petty_id ? v.id === s.petty_id : same(v.name, s.name));
// petty cash expenses, for the accounts. Only an admin sees everyone's, so anyone else gets none rather than part.
async function loadSpent() {
  const { session } = ok(await pc.auth.getSession());
  if (!session || !ok(await pc.rpc('is_admin'))) return null;
  const out = [];
  for (let from = 0; ; from += 1000) {
    const rows = ok(await pc.from('transactions').select('*').is('deleted_at', null).order('txn_date').order('uid').range(from, from + 999));
    out.push(...rows); if (rows.length < 1000) return out;
  }
}
async function loadPetty() {
  try {
    const all = async (name, cols) => {
      const out = [];
      for (let from = 0; ; from += 1000) { const rows = ok(await pc.from(name).select(cols).order('id').range(from, from + 999)); out.push(...rows); if (rows.length < 1000) return out; }
    };
    const { session } = ok(await pc.auth.getSession());
    wageData = session && ok(await pc.rpc('is_payroll_admin')) ? { slips: await all('payslips', 'id,period,run,gross,total_deductions,net,paid_at,employee_name,employee_code,branch,erp_branch_id'), lines: await all('pay_lines', 'id,payslip_id,amount,paid_at,payment_kind,transfer_ref,batch,method,period,run') } : null;
  } catch (_) { wageData = null; }
  try {
    pettyCashRows = await loadSpent();
    pettySpent = pettyCashRows ? pettyCashRows.filter(t => t.type === 'expense') : null;
    pettyProfiles = pettyCashRows ? ok(await pc.from('profiles').select('user_id,email,approved')) : [];
  } catch (_) { pettyCashRows = null; pettySpent = null; pettyProfiles = []; }
  try {
    const { session } = ok(await pc.auth.getSession());
    pettyUserId = session?.user?.id || null;
    if (!session) { petty = null; pettyAll = []; pItems = []; uoms = []; return; }
    [pettyAll, pItems, uoms] = await Promise.all([
      pc.from('vendors').select('*').order('name').then(ok),
      pc.from('items').select('*').order('name').then(ok),
      pc.from('uoms').select('*').order('name').then(ok)
    ]);
    petty = pettyAll.filter(v => !v.merged_into);
  } catch (_) { petty = null; pettyAll = []; pItems = []; uoms = []; }
  try {
    pettyControlError = '';
    if (!pettyUserId || !ok(await pc.rpc('is_admin'))) { pettyTopups = []; pettyCounts = []; return; }
    [pettyTopups, pettyCounts] = await Promise.all([
      pc.from('cash_topup_requests').select('*').order('created_at', { ascending: false }).limit(250).then(ok),
      pc.from('cash_counts').select('*').order('counted_on', { ascending: false }).limit(250).then(ok)
    ]);
  } catch (e) { pettyTopups = []; pettyCounts = []; pettyControlError = e.message || String(e); }
}
// Petty Cash holds the vendor details; Cash Desk adds category, terms and credit limit
const details = v => ({ trn: v.vendor_trn || null, not_vat: !!v.not_vat, contact_name: v.contact_name || null, phone: v.phone || null, address: v.address || null, active: v.active, pay_type: v.credit ? 'Credit' : 'Cash' });
const differs = (s, v) => Object.entries(details(v)).filter(([k, x]) => String(s[k] ?? '') !== String(x ?? '')).map(([k]) => k);
async function send(s, match) {
  const v = match || linked(s);
  const row = { credit: s.pay_type === 'Credit', name: s.name, vendor_trn: s.trn, not_vat: s.not_vat, active: s.active !== false, contact_name: s.contact_name, phone: s.phone, address: s.address };
  const res = ok(await (v ? pc.from('vendors').update(row).eq('id', v.id) : pc.from('vendors').insert(row)).select('id'));
  if (!res.length) throw new Error('Not saved. Sign in on the Admin page as admin.');
  return res[0].id;
}
async function readVendors() {
  if (!petty || !suppliers) return;
  for (const s of suppliers) {
    const v = linked(s);
    if (!v || (!s.single && differs(s, v).length)) continue;
    if (s.single && v.name !== s.name) {
      ok(await sb.rpc('cd_rename_vendor', { p_old: s.name, p_new: v.name }));
      for (const list of [bills, cheques, bank, plan, owed, pos, credits]) for (const x of list || []) { if (x.supplier === s.name) x.supplier = v.name; if (x.payee && same(x.payee, s.name)) x.payee = v.name; }
      s.name = v.name;
    }
    Object.assign(s, details(v), { petty_id: v.id });
  }
}
// a mixed invoice counts under each of its categories
const pettyShares = () => (pettySpent || []).flatMap(t => window.woflSplit(t).map(p => ({ ...p, t })));
const pettyRows = () => pettySpent && pettyShares().map(({ category, subcategory, amount, t }) => ({ petty: true, day: t.txn_date, amount, vat: +t.amount ? (+t.vat_amount || 0) * amount / +t.amount : 0,
  account: books.pettyAccount(setup.petty_accounts, category, subcategory, setup.categories),
  notes: [t.employee_name, subcategory || category, t.notes].filter(Boolean).join(' · ') }));
const bookData = () => ({ setup: { ...setup, suppliers }, sales, bank, bills, cheques, statements, petty: pettyRows(), wages: wageData });
const pettyWarning = () => {
  const from = setup.salary_books_from;
  const loose = from && wageData && window.WoflWages?.unmatchedBank
    ? window.WoflWages.unmatchedBank(bank, setup.salary_matches || [], from).length
    : 0;
  return [pettySpent ? '' : h('p', { className: 'msg' }, 'Petty cash expenses are not included. Sign in on the Admin page as admin, then reload. Until then, money sent to petty cash counts as the cost.'),
    from && !wageData ? h('p', { className: 'msg' }, 'Salaries owed are not included. Sign in on the Admin page as admin, then reload.') : '',
    loose ? h('p', { className: 'msg' }, `${loose} salary bank payment(s) are not matched to payslips and may be counted twice. Open Payroll, then Bank match.`) : ''];
};
function sync(s) {
  if (!petty) return '?';
  const v = linked(s);
  return !v ? 'Not in Petty Cash' : !s.single && differs(s, v).length ? 'Check details' : 'OK';
}
async function all(table) {
  const out = [];
  for (let from = 0; ; from += 1000) {
    const rows = ok(await sb.from(table).select('*').order('day').order('id').range(from, from + 999));
    out.push(...rows); if (rows.length < 1000) return out;
  }
}
async function reload() {
  const [setupRows] = await Promise.all([
    sb.from('cd_setup').select('*').then(ok), loadPetty(), loadChanges()
  ]);
  setup = Object.fromEntries(setupRows.map(r => [r.key, r.value]));
  if (!setup.channels) throw new Error('No data yet. Run the import file in Supabase.');
  const optional = async (missing, read, fallback) => {
    try { return await read(); }
    catch (e) { if (missing.test(e.message)) return fallback; throw e; }
  };
  const [salesBank, vendorTables, posRows, budgetRows, planning, statementRows] = await Promise.all([
    Promise.all([all('cd_sales'), all('cd_bank')]),
    optional(/cd_(suppliers|bills|cheques)/, () => Promise.all([all('cd_suppliers'), all('cd_bills'), all('cd_cheques')]), [null, null, null]),
    optional(/cd_pos/, () => all('cd_pos'), []),
    optional(/cd_budget/, () => all('cd_budget'), null),
    optional(/cd_(plan|owed)/, () => Promise.all([all('cd_plan'), all('cd_owed')]), [null, null]),
    optional(/cd_statements/, () => all('cd_statements'), null)
  ]);
  const activeRows = rows => (rows || []).filter(r => !r.voided_at);
  [sales, bank] = salesBank.map(activeRows);
  [suppliers, bills, cheques] = vendorTables.map(rows => rows && activeRows(rows));
  pos = posRows;
  budget = budgetRows;
  [plan, owed] = planning;
  // An older project may not have the optional statements table yet. Keep the
  // module usable with an empty list so the screen can explain what is missing
  // instead of disappearing from navigation.
  statements = statementRows || [];
  // bills carry their amount net of credit notes, so balances, payments and accounts all agree
  credits = (bills || []).filter(b => b.credit_of);
  bills &&= bills.filter(b => !b.credit_of).map(b => ({ ...b, gross: +b.amount, amount: Math.round((+b.amount + sum(credits.filter(c => c.credit_of === b.invoice_no).map(c => c.amount))) * 100) / 100 }));
  await readVendors();
}
// payments are never typed twice: they are read from the bank ledger by invoice or cheque number
const outs = () => bank.filter(b => +b.money_out && b.type !== 'Inter-account transfer');
const paid = (ref, type) => ref ? sum(outs().filter(b => b.ref === ref && (!type || b.type === type)).map(b => b.money_out)) : 0;
let cache = null, openVendor = '', mode = '', billType = '', pos = [], credits = [], vendorQuery = '', vendorScope = 'Active', procureMode = 'po', procVendorId = '', paymentEdit = null, procurementBillEdit = null, procurementOrderEdit = null;
const alloc = () => cache ||= books.allocate(bank, bills, cheques, suppliers);
const settled = b => alloc().paid.get(b) || 0;
const owing = b => Math.round((b.amount - settled(b)) * 100) / 100;
const dueDate = b => b.due || b.day;
const billStatus = b => b.gross && !+b.amount ? 'Credited' : !+b.amount ? 'NO AMOUNT' : owing(b) < -0.005 ? 'OVERPAID' : owing(b) <= 0.005 ? 'Paid' : dueDate(b) < today() ? 'OVERDUE' : owing(b) < b.amount ? 'Part paid' : 'Unpaid';
const chequeStatus = c => paid(c.cheque_no, 'Cheque cleared') ? 'Cleared' : c.status;
const paymentsTo = name => outs().filter(b => {
  const bill = alloc().by.get(b)?.find(x => x.invoice_no);
  const chq = !bill && b.type === 'Cheque cleared' && b.ref && (cheques || []).find(x => x.cheque_no === b.ref);
  // names match ignoring capitals, as the workbook does
  return String((bill ? bill.supplier : chq ? chq.payee : b.payee) || '').trim().toLowerCase() === name.trim().toLowerCase();
});
const paidTo = name => sum(paymentsTo(name).map(b => b.money_out));
const later = days => new Date(Date.parse(today()) + days * 864e5).toISOString().slice(0, 10);
const setValues = pairs => pairs.forEach(([i, v]) => {
  if (v && i.options && ![...i.options].some(o => o.value === v)) i.add(new Option(v, v));
  i.value = v ?? '';
});
const gross = s => sum(Object.values(s.amounts));
const net = s => sum(setup.channels.map(c => (s.amounts[c.name] || 0) * (1 - c.rate)));
const vatOf = books.vatPart, exVat = amount => Math.round((amount - vatOf(amount)) * 100) / 100;
const cash = s => Object.entries(s.amounts).reduce((t, [k, v]) => t + (k.toUpperCase() === 'CASH' ? v : 0), 0);
const pettyCashPeople = () => {
  if (!pettyCashRows) return [];
  const people = new Map();
  const personName = uid => pettyProfiles.find(p => p.user_id === uid)?.email || 'Petty cash account';
  for (const t of pettyCashRows) {
    const uid = t.user_id || 'unassigned', row = people.get(uid) || { uid, name: personName(uid), received: 0, spent: 0, transferred: 0 };
    if (t.type === 'received') row.received += +t.amount || 0;
    else if (t.type === 'expense') row.spent += +t.amount || 0;
    else if (t.type === 'transfer') row.transferred += +t.amount || 0;
    people.set(uid, row);
  }
  return [...people.values()].map(row => ({ ...row, balance: Math.round((row.received - row.spent - row.transferred) * 100) / 100 }))
    .filter(row => row.received || row.spent || row.transferred)
    .sort((a, b) => b.balance - a.balance || a.name.localeCompare(b.name));
};
const pettyCashBalance = () => pettyCashRows ? sum(pettyCashPeople().map(row => row.balance)) : null;
const isPettyCashAccount = a => String(a?.name || '').trim().toLowerCase() === 'cash on hand';
const balance = a => isPettyCashAccount(a) && pettyCashBalance() !== null
  ? pettyCashBalance()
  : +a.opening + sum(bank.filter(b => b.account === a.name).map(b => (+b.money_in || 0) - (+b.money_out || 0)));
const waiting = () => sales.filter(s => !s.deposit_ref && cash(s) > 0);

// months are stored as 2026-12 and shown as December - 2026
const monthName = m => new Date(m + '-15T00:00:00Z').toLocaleDateString('en-GB', { month: 'long', timeZone: 'UTC' }) + ' - ' + m.slice(0, 4);
const monthField = (label, months, all) => {
  const [el, i] = field(label, '', []);
  if (all) i.add(new Option('All months', ''));
  for (const m of months) i.add(new Option(monthName(m), m));
  return [el, i];
};

const copyJson = value => JSON.parse(JSON.stringify(value));
const forecastSnapshot = source => ({ assumptions: copyJson(source.assumptions), channels: copyJson(source.channels || []), weights: copyJson(source.weights || [1, 1, 1, 1, 1, 1, 1]), accounts: copyJson(source.accounts || []), types: copyJson(source.types || []), sites: copyJson(source.sites || []) });
const planMonths = plan => plan?.assumptions?.months || [];
function forecastPlans() {
  if (!setup?.assumptions) return [];
  const stored = Array.isArray(setup.forecast_plans) ? setup.forecast_plans.filter(p => p?.assumptions?.months?.length) : [];
  const year = today().slice(0, 4), existing = stored.find(p => String(p.year) === year);
  const base = existing || { id: `forecast-${year}`, year, name: `${year} Forecast (current)`, ...forecastSnapshot(setup) };
  return [base, ...stored.filter(p => p.id !== base.id)];
}
const selectedForecastPlan = () => {
  const list = forecastPlans(), found = list.find(p => p.id === forecastPlanId);
  return found || list[0] || null;
};
const setupForForecastPlan = p => p ? { ...setup, ...copyJson({ assumptions: p.assumptions, channels: p.channels, weights: p.weights, accounts: p.accounts, types: p.types, sites: p.sites }) } : setup;
const budgetForForecastPlan = p => {
  const months = new Set(planMonths(p));
  return (budget || []).filter(row => months.has(String(row.day || '').slice(0, 7)));
};
const monthsForYear = year => Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, '0')}`);
function newForecastPlan(source, year) {
  const snapshot = forecastSnapshot(setupForForecastPlan(source)), a = snapshot.assumptions;
  const oldMonths = a.months || [], oldValues = new Map(oldMonths.map((m, i) => [m.slice(5), i]));
  a.months = monthsForYear(year);
  for (const line of a.lines || []) {
    const values = Array.isArray(line.values) ? line.values : [];
    line.values = a.months.map(m => values[oldValues.get(m.slice(5))] ?? values[0] ?? 0);
  }
  for (const values of Object.values(a.funding || {})) {
    if (!Array.isArray(values)) continue;
    const old = values.slice(); values.splice(0, values.length, ...a.months.map(m => old[oldValues.get(m.slice(5))] ?? old[0] ?? 0));
  }
  return { id: `forecast-${year}`, year, name: `${year} Forecast`, ...snapshot };
}

// an inactive branch keeps its old entries but is no longer offered for new ones
const inactive = () => setup.inactive || [];
const tracking = () => setup?.track_branches !== false;
const salesBranches = () => tracking() ? active(setup.branches) : ['Main'];
const active = list => list.filter(b => !inactive().includes(b));
let changes = null, me = '', changeView = 'To review';
async function loadChanges() {
  try {
    me = ok(await sb.auth.getSession()).session.user.id;
    const q = () => sb.from('cd_history').select('*').order('id', { ascending: false });
    const [waiting, latest] = await Promise.all([q().neq('by_id', me).is('reviewed_at', null).limit(500).then(ok), q().limit(200).then(ok)]);
    changes = { waiting, latest };
  } catch (_) { changes = null; }
}
const AREAS = { cd_setup: 'Settings', cd_plan: 'Planned payment', cd_suppliers: 'Vendor', cd_bills: 'Bill', cd_cheques: 'Cheque', cd_bank: 'Bank entry', cd_sales: 'Sales', cd_pos: 'Purchase order', cd_owed: 'Amount owed' };
// every value that differs, one line each
function differences(a, b, path = '') {
  if (JSON.stringify(a) === JSON.stringify(b)) return [];
  if ([a, b].every(x => x == null || typeof x === 'object') && (a || b)) return [...new Set([...Object.keys(a || {}), ...Object.keys(b || {})])].flatMap(k => differences(a?.[k], b?.[k], path ? `${path} › ${k}` : k));
  const show = v => v === undefined || v === null || v === '' ? 'empty' : String(v);
  return [`${path}: ${show(a)} → ${show(b)}`];
}
function changeLines(c) {
  const all = differences(c.old || {}, c.new || {}).filter(x => !/^(id|created_at|updated_at):/.test(x));
  if (c.action === 'UPDATE') return all;
  return all.map(x => c.action === 'INSERT' ? x.replace(': empty → ', ': ') : x.replace(/ → empty$/, ''));
}
const saveSetup = async (key, value) => ok(await sb.from('cd_setup').upsert({ key, value }));
const COMPANY = [['name', 'Company name'], ['address', 'Address'], ['tel', 'Tel', 'tel'], ['phone', 'Phone number', 'tel'], ['email', 'Email address', 'email'], ['trn', 'TRN no.']];
const BRANCH = [['building', 'Building / shop no.'], ['street', 'Street'], ['area', 'Area'], ['city', 'City / emirate'], ['country', 'Country'], ['pobox', 'PO Box'],
  ['contact', 'Contact person'], ['tel', 'Tel', 'tel'], ['phone', 'Phone number', 'tel'], ['email', 'Email address', 'email']];
const detailFields = (list, saved) => {
  const made = list.map(([key, label, type]) => [key, ...field(label, type)]);
  setValues(made.map(([key, , i]) => [i, saved[key]]));
  return { grid: h('div', { className: 'grid' }, made.map(x => x[1])), read: () => Object.fromEntries(made.map(([key, , i]) => [key, i.value.trim()])) };
};
const openPanels = new Set();
// company and delivery details are typed once on Home and read from there
const companyLines = co => [co.address, co.tel && 'Tel: ' + co.tel, co.phone && 'Phone: ' + co.phone, co.email && 'Email: ' + co.email, co.trn && 'TRN: ' + co.trn].filter(Boolean);
const deliveryLines = branch => {
  const b = setup.branch_info?.[branch] || {};
  const address = [b.building, b.street, b.area, b.city, b.country, b.pobox && 'PO Box ' + b.pobox].filter(Boolean).join(', ');
  const contact = [b.contact, b.tel && 'Tel: ' + b.tel, b.phone && 'Phone: ' + b.phone, b.email].filter(Boolean).join(', ');
  return [address, contact && 'Contact: ' + contact].filter(Boolean);
};
const panel = (id, title, ...body) => h('details', { className: 'card', open: openPanels.has(id), ontoggle: e => openPanels[e.target.open ? 'add' : 'delete'](id) }, h('summary', {}, title), body);

function companyDetails() {
  const co = detailFields(COMPANY, setup.company || {});
  return panel('company', 'Company details' + (setup.company?.name ? ': ' + setup.company.name : ''),
    form(co.grid, () => saveSetup('company', { ...setup.company, ...co.read() })));
}
function branchDetails() {
  const info = setup.branch_info || {};
  const rows = setup.branches.map(b => {
    const d = detailFields(BRANCH, info[b] || {}), off = inactive().includes(b);
    const f = form(d.grid, () => saveSetup('branch_info', { ...info, [b]: d.read() }));
    f.lastChild.append(h('button', { type: 'button', onclick: async e => {
      try { await saveSetup('inactive', off ? inactive().filter(x => x !== b) : [...inactive(), b]); await reload(); draw(); }
      catch (err) { e.target.textContent = err.message; }
    } }, off ? 'Make active' : 'Make inactive'));
    return panel('branch ' + b, off ? b + ' (inactive)' : b, f);
  });
  const [nl, name] = field('Branch name'), d = detailFields(BRANCH, {});
  const add = form([nl, d.grid], async () => {
    const n = name.value.trim();
    if (!n) throw new Error('Type the branch name.');
    if ([...setup.branches, ...setup.sites].some(b => b.toLowerCase() === n.toLowerCase())) throw new Error('This name already exists.');
    await saveSetup('branch_info', { ...info, [n]: d.read() });
    await saveSetup('sites', [...setup.sites, n]);
    await saveSetup('branches', [...setup.branches, n]);
  });
  add.lastChild.firstChild.textContent = 'Add branch';
  const [tl, track] = field('Track figures by branch', '', ['Yes', 'No']);
  track.value = tracking() ? 'Yes' : 'No';
  track.onchange = async () => { try { await saveSetup('track_branches', track.value === 'Yes'); await reload(); draw(); } catch (e) { tl.append(h('span', { className: 'msg' }, e.message)); } };
  return [h('h3', {}, 'Branches'), h('div', { className: 'card grid' }, tl), ...rows, panel('new branch', '+ Add branch', add)];
}

// chart of accounts: the account names are the categories the reports already total by; codes are kept beside them
const codeOf = name => setup.account_codes?.[name] || '';
const accountName = name => [codeOf(name), name].filter(Boolean).join(' ');
const accountField = label => {
  const [el, i] = field(label, '', []);
  const open = setup.categories.filter(c => !(setup.inactive_accounts || []).includes(c)).sort((a, b) => accountName(a).localeCompare(accountName(b)));
  i.add(new Option('—', ''));
  for (const c of open) i.add(new Option(accountName(c), c));
  return [el, i];
};
const impactHint = (category, branch, direction) => {
  const note = h('p', { className: 'erp-impact', role: 'status' });
  const update = () => {
    const account = category.value || 'Uncategorised';
    const site = branch?.value || 'Company-wide';
    const source = erpLedger.loaded ? 'ERP posting map is active' : 'ERP posting map is not loaded yet';
    note.textContent = `${direction?.value || 'Entry'} → ${account} · branch: ${site}. ${source}. This choice controls the P&L and cashflow classification.`;
  };
  [category, branch, direction].filter(Boolean).forEach(i => i.addEventListener('change', update)); update();
  return note;
};
const accountTypes = () => [...new Set(['Expense', 'Cost of Goods Sold', 'Income', 'Bank', 'Other Current Asset', 'Fixed Asset', 'Other Asset', 'Accounts Payable', 'Other Current Liability', 'Equity', 'Non-Posting', ...Object.values(setup.account_info || {}).map(a => a.type).filter(Boolean)])];
function chartOfAccounts(row) {
  const off = setup.inactive_accounts || [], codes = setup.account_codes || {};
  const info = setup.account_info || {}, types = accountTypes();
  const [yl, type] = field('Account type', '', ['', ...types]);
  const [cl, code] = field('Account code'), [nl, name] = field('Account name'), [sl, state] = field('Status', '', ['Active', 'Inactive']);
  if (row) { setValues([[code, codes[row.name]], [name, row.name], [state, off.includes(row.name) ? 'Inactive' : 'Active'], [type, info[row.name]?.type]]); name.readOnly = true; }
  // a vendor has one account: ticking it here moves it to this one
  const all = [...(suppliers || [])].filter(v => v.id).sort((a, b) => a.name.localeCompare(b.name));
  const picks = all.map(v => {
    const mine = !!row && v.category === row.name, box = h('input', { type: 'checkbox', checked: mine, disabled: mine });
    return { v, box, el: h('label', { className: 'pick', style: 'align-items:center;gap:8px;grid-auto-flow:column;justify-content:start' }, box, ` ${v.name}${!mine && v.category ? ` (now ${accountName(v.category)})` : ''}`) };
  });
  const find = h('input', { type: 'search', placeholder: 'Search vendors', ariaLabel: 'Search vendors' });
  find.oninput = () => picks.forEach(p => { p.el.style.display = p.v.name.toLowerCase().includes(find.value.trim().toLowerCase()) ? '' : 'none'; });
  find.onkeydown = e => { if (e.key === 'Enter') e.preventDefault(); };
  const linker = h('details', {}, h('summary', {}, 'Link vendors'), find,
    h('div', { style: 'max-height:240px;overflow:auto' }, picks.map(p => p.el)),
    h('p', { className: 'msg' }, 'To move a vendor out, open the other account and tick it there.'));
  const f = form([h('b', {}, row ? 'Edit account' : 'Add account'), h('div', { className: 'grid' }, cl, nl, yl, sl), linker], async () => {
    const n = row ? row.name : name.value.trim(), c = code.value.trim();
    if (!n) throw new Error('Type the account name.');
    if (!row && setup.categories.some(x => x.toLowerCase() === n.toLowerCase())) throw new Error('This account already exists.');
    if (c && setup.categories.some(x => x !== n && codes[x] === c)) throw new Error('This code is already used.');
    await saveSetup('account_codes', { ...codes, [n]: c });
    await saveSetup('inactive_accounts', [...off.filter(x => x !== n), ...(state.value === 'Inactive' ? [n] : [])]);
    await saveSetup('account_info', { ...info, [n]: { ...info[n], type: type.value } });
    const chosen = picks.filter(p => p.box.checked && !p.box.disabled).map(p => p.v);
    if (chosen.length && state.value === 'Inactive') throw new Error('Make the account Active before linking vendors.');
    const old = (bills || []).filter(b => chosen.some(v => v.name === b.supplier && v.category)).length;
    if (old && !confirm(`${old} saved bill(s) of these vendors may move to ${n} in the reports. Continue?`)) throw new Error('Nothing was linked.');
    if (!row) await saveSetup('categories', [...setup.categories, n]);
    for (const v of chosen) await write('cd_suppliers', { category: n }, v.id);
  }, row && (async () => {
    // entries already posted keep the account name, so past reports do not change
    await saveSetup('categories', setup.categories.filter(x => x !== row.name));
    await saveSetup('inactive_accounts', off.filter(x => x !== row.name));
    const { [row.name]: c, ...restCodes } = codes, { [row.name]: i, ...restInfo } = info;
    await saveSetup('account_codes', restCodes);
    await saveSetup('account_info', restInfo);
  }));
  const vendors = a => (suppliers || []).filter(v => v.category === a.name).map(v => v.name).join(', ');
  return [f, table([['Account', a => accountName(a.name)], ['Type', a => info[a.name]?.type], ['Vendors', vendors], ['Status', a => off.includes(a.name) ? 'Inactive' : 'Active']],
    setup.categories.map(name => ({ name })).sort((a, b) => accountName(a.name).localeCompare(accountName(b.name))), draw)];
}

function pettyLinks() {
  if (!pettySpent) return pettyWarning();
  const used = new Map();
  for (const p of pettyShares()) {
    const key = p.subcategory ? `${p.category} / ${p.subcategory}` : p.category;
    const row = used.get(key) || used.set(key, { key, category: p.category, subcategory: p.subcategory, total: 0 }).get(key);
    row.total += p.amount;
  }
  if (!used.size) return [];
  const links = setup.petty_accounts || {};
  const rows = [...used.values()].sort((a, b) => a.key.localeCompare(b.key)).map(r => {
    const auto = books.pettyAccount({ ...links, [r.key]: '' }, r.category, r.subcategory, setup.categories);
    const pick = h('select', { ariaLabel: `Account for ${r.key}` }, new Option(`Automatic: ${accountName(auto)}`, ''),
      setup.categories.map(c => new Option(accountName(c), c)));
    pick.value = links[r.key] || '';
    return { ...r, pick };
  });
  // links for categories not used yet are kept
  const save = async () => {
    const next = { ...links };
    for (const r of rows) if (r.pick.value) next[r.key] = r.pick.value; else delete next[r.key];
    await saveSetup('petty_accounts', next);
  };
  return [form([h('b', {}, 'Petty cash categories'), h('p', {}, 'Choose the account each petty cash category counts under.'),
    table([['Petty cash category', r => r.key], ['Spent', r => money(r.total), 1], ['Account', r => r.pick]], rows)], save)];
}

const field = (label, type = 'text', options) => {
  const i = options ? h('select', {}, options.map(option => {
    const [value, text] = Array.isArray(option) ? option : [option, option];
    return new Option(text || '—', value ?? '');
  })) : h('input', { type, inputMode: type === 'text' ? 'text' : '', autocomplete: 'off' });
  if (type === 'number') Object.assign(i, { step: '0.01', min: '0', inputMode: 'decimal' });
  const el = h('label', {}, label, i);
  if (!tracking() && (label === 'Branch' || label === 'Site')) el.style.display = 'none';
  return [el, i];
};
// table: cols = [title, value(row), isNumber]
// phones show each row of a narrow table as its own card (see index.html)
const table = (cols, rows, pick) => h('div', { className: 'card scroll' + (cols.length <= 8 ? ' stack' : '') }, h('table', {},
  h('thead', {}, h('tr', {}, cols.map((c, n) => h('th', { className: (c[2] ? 'n' : '') + (n ? '' : ' first') }, c[0])))),
  h('tbody', {}, rows.map(r => {
    const tr = h('tr', {}, cols.map((c, n) => h('td', { className: (c[2] ? 'n' : '') + (n ? '' : ' first') }, [c[1](r) ?? ''].flat())));
    cols.forEach((c, n) => tr.children[n].setAttribute('data-label', c[0]));
    if (pick) { tr.tabIndex = 0; tr.onclick = () => pick(r); tr.onkeydown = e => { if (e.key === 'Enter' && e.target === tr) pick(r); }; }
    return tr;
  }))));

const cellText = value => value instanceof Node ? value.textContent.trim() : String(value ?? '').trim();
const reportCell = (col, row) => {
  const text = cellText(col[1](row));
  if (!col[2] || !text) return text;
  const n = Number(text.replace(/,/g, '').replace(/^AED\s*/i, ''));
  return Number.isFinite(n) ? n : text;
};
const reportForTable = (title, file, cols, rows) => ({ title, name: title, file, head: cols.map(c => c[0]), rows: rows.map(row => cols.map(c => reportCell(c, row))) });
function smartTable({ title, file, cols, rows, pick, className = '' }) {
  let query = '', sort = 0, sorting = false, descending = false;
  const search = h('input', { type: 'search', placeholder: 'Filter every column…', ariaLabel: `Filter ${title}` });
  const sortBy = h('select', { ariaLabel: `Sort ${title}` }, cols.map((c, i) => new Option(`Sort by ${c[0]}`, String(i))));
  const direction = h('button', { type: 'button' }, 'Ascending');
  const count = h('span', { className: 'table-count' });
  const exportBox = h('span', { className: 'table-export' });
  const body = h('div');
  const textFor = row => cols.map(c => cellText(c[1](row))).join(' ').toLowerCase();
  const compare = (a, b) => {
    const ca = cols[sort], av = reportCell(ca, a), bv = reportCell(ca, b);
    const an = typeof av === 'number', bn = typeof bv === 'number';
    if (an && bn) return av - bv;
    return String(av).localeCompare(String(bv), undefined, { numeric: true, sensitivity: 'base' });
  };
  const render = () => {
    const visible = rows.filter(row => !query || textFor(row).includes(query));
    if (sorting) visible.sort((a, b) => { const result = compare(a, b); return descending ? -result : result; });
    count.textContent = `${visible.length} of ${rows.length}`;
    body.replaceChildren(visible.length
      ? table(cols, visible, pick)
      : emptyState(query ? 'No matching records' : `No ${title.toLowerCase()} yet`, query ? 'Clear the search to see every record again.' : 'Once records are added, they will appear here with filtering and export controls.', query ? () => { search.value = ''; query = ''; render(); } : null, query ? 'Clear filter' : ''));
    exportBox.replaceChildren();
    if (typeof window.woflExportButtons === 'function') window.woflExportButtons(exportBox,
      () => reportForTable(title, file, cols, visible));
  };
  search.oninput = () => { query = search.value.trim().toLowerCase(); render(); };
  sortBy.onchange = () => { sort = +sortBy.value; sorting = true; render(); };
  direction.onclick = () => { descending = !descending; direction.textContent = descending ? 'Descending' : 'Ascending'; render(); };
  render();
  return h('div', { className: `smart-table ${className}` }, h('div', { className: 'table-tools' }, search, sortBy, direction, count, exportBox), body);
}

// Consistent module header for the operational workspaces. It keeps the
// current workflow visible while giving users a quick read of the live scope
// before they enter a form or filter a register.
function workspaceHero(eyebrow, title, description, stats = [], action = null) {
  return h('section', { className: 'workspace-hero card' },
    h('div', { className: 'workspace-hero-copy' }, h('span', { className: 'eyebrow' }, eyebrow), h('h2', {}, title), h('p', {}, description)),
    h('div', { className: 'workspace-hero-side' },
      h('div', { className: 'workspace-hero-stats' }, stats.map(([label, value, tone]) => h('div', { className: `workspace-stat${tone ? ` ${tone}` : ''}` }, h('span', {}, label), h('strong', {}, value)))),
      action || ''));
}

// shared save / delete bar: blocks double taps, shows database errors, redraws on success
function form(body, save, remove, removeLabel = 'Delete') {
  const msg = h('span', { className: 'msg', role: 'status' }), btn = h('button', { className: 'main' }, 'Save');
  const bar = h('div', { className: 'bar' }, btn, msg);
  const f = h('form', { className: 'card' }, body, bar);
  const run = async job => {
    btn.disabled = true; msg.textContent = 'Saving…';
    try { await job(); await reload(); draw(); toast('Saved successfully'); }
    catch (e) { msg.textContent = e.code === '23505' ? 'Already entered: same date and branch, or same number.' : e.message; toast(msg.textContent, 'bad'); btn.disabled = false; }
  };
  f.onsubmit = e => { e.preventDefault(); run(save); };
  if (remove) bar.append(h('button', { type: 'button', onclick: () => draw() }, 'Cancel'),
    h('button', { type: 'button', onclick: e => { if (e.target.textContent === removeLabel) e.target.textContent = `Tap again to ${removeLabel.toLowerCase()}`; else run(remove); } }, removeLabel));
  return f;
}
async function voidLegacyEntry(tableName, id) {
  const reason = prompt('Reason for voiding this record:');
  if (!reason?.trim()) return;
  await sb.rpc('cd_void_entries', { p_table: tableName, p_ids: [id], p_reason: reason.trim() }).then(ok);
}
// many bank entries at once: a sheet that takes a block copied from Excel, starting at any cell
function pasteBank() {
  const COLS = ['Date', 'Account', 'Type', 'In', 'Out', 'Payee', 'Ref', 'Channel', 'Site', 'Notes'];
  const [al, account] = field('Account (if cell is empty)', '', setup.accounts.map(a => a.name));
  const [tl, type] = field('Type (if cell is empty)', '', ['', ...setup.types.map(t => t.name)]);
  const body = h('tbody'), out = h('p'), again = h('input', { type: 'checkbox' }), cells = [];
  const addRow = () => {
    const inputs = COLS.map((c, n) => {
      const i = h('input', { type: 'text', autocomplete: 'off', ariaLabel: c });
      i.dataset.col = n; i.dataset.row = cells.length;
      i.style.cssText = `width:${[100, 90, 140, 90, 90, 130, 90, 100, 90, 140][n]}px;min-height:34px;border-radius:0;padding:0 6px`;
      return i;
    });
    const status = h('td'); cells.push({ inputs, status });
    body.append(h('tr', {}, inputs.map(i => h('td', { style: 'padding:0' }, i)), status));
  };
  for (let n = 0; n < 5; n++) addRow();
  let lines = [], ready = [];
  const key = r => [r.day, r.account, +r.money_in || 0, +r.money_out || 0, String(r.ref || r.payee || '').toLowerCase()].join('|');
  const check = () => {
    for (const c of cells) { c.status.textContent = ''; c.status.className = ''; }
    const used = cells.filter(c => c.inputs.some(i => i.value.trim()));
    lines = used.length ? books.pasted([COLS, ...used.map(c => c.inputs.map(i => i.value))].map(r => r.join('\t')).join('\n'),
      { accounts: setup.accounts.map(a => a.name), types: setup.types, sites: setup.sites, account: account.value, type: type.value, codes: setup.account_codes || {},
        channels: setup.channels.map(c => c.name), categories: [...new Set([...setup.categories, ...setup.channels.map(c => c.name)])] }) : [];
    const have = new Set(bank.map(key));
    lines.forEach((l, n) => {
      const seen = !l.errors.length && have.has(key(l.row)), s = used[n].status;
      l.skip = seen && !again.checked;
      s.className = l.errors.length ? 'msg' : '';
      s.textContent = l.errors.join(', ') || (seen ? (l.skip ? 'Already entered? Skipped' : 'Already entered? Will save') : 'OK' + (l.row.category ? ' · ' + l.row.category : ''));
    });
    ready = lines.filter(l => !l.errors.length && !l.skip).map(l => l.row);
    const bad = lines.filter(l => l.errors.length).length;
    out.textContent = lines.length ? `${ready.length} to save · In ${money(sum(ready.map(r => r.money_in)))} · Out ${money(sum(ready.map(r => r.money_out)))}` + (bad ? ` · ${bad} with errors (nothing is saved until fixed)` : '') : '';
  };
  body.onpaste = e => {
    const text = e.clipboardData.getData('text/plain').replace(/[\r\n]+$/, '');
    if (!/[\t\n]/.test(text)) return; // a single value pastes as usual
    e.preventDefault();
    const top = +e.target.dataset.row, left = +e.target.dataset.col;
    text.split(/\r?\n/).forEach((line, r) => {
      while (cells.length <= top + r) addRow();
      line.split('\t').forEach((v, c) => { const i = cells[top + r].inputs[left + c]; if (i) i.value = v.trim(); });
    });
    check();
  };
  body.oninput = account.onchange = type.onchange = again.onchange = check;
  // Enter moves down as in Excel, it does not save
  body.onkeydown = e => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const r = +e.target.dataset.row + 1;
    if (r === cells.length) addRow();
    cells[r].inputs[+e.target.dataset.col].focus();
  };
  const sheet = h('div', { className: 'card scroll' }, h('table', {}, h('thead', {}, h('tr', {}, [...COLS, 'Check'].map(c => h('th', {}, c)))), body));
  const f = form([h('p', {}, 'Click the cell where your first copied column belongs, then paste. You can paste several columns and rows, and repeat for columns that are apart in Excel. Dates are read as day/month/year.'),
    h('div', { className: 'grid' }, al, tl), sheet, h('button', { type: 'button', onclick: addRow }, '+ Add row'),
    h('label', { className: 'pick' }, again, 'Also save rows that look already entered'), out], async () => {
    check();
    if (lines.some(l => l.errors.length)) throw new Error('Fix the rows with errors.');
    if (!ready.length) throw new Error('Nothing to save.');
    // one insert: all rows are saved, or none
    ok(await sb.from('cd_bank').insert(ready).select('id'));
  });
  f.lastChild.firstChild.textContent = 'Save all';
  return panel('paste bank', 'Paste from Excel (many entries)', f);
}

// POS transaction reports dropped on Sales: checked and shown first, saved only on Import
let imp = null; // { reports, picks: { branches, channels }, cash, saved, done }
const cents2 = n => Math.round(n * 100) / 100;

// Import transparency: this mirrors fin.auto_post_cashdesk_row/app51.sql without
// creating a journal.  Reviewers can see the exact mapped accounts and the
// account balance movement before the source import is committed.
const impactMoney = n => Math.round((+n || 0) * 100) / 100;
const impactAccount = source => (erpLedger.accounts || []).find(a => a.active !== false && a.source_category === source)
  || (source === 'ERP:output_vat' ? (erpLedger.accounts || []).find(a => a.active !== false && a.code === 'ERP-220000') : null);
const impactSigned = (debit, credit) => {
  const d = impactMoney(debit), c = impactMoney(credit);
  return d >= c ? { debit: d - c, credit: 0 } : { debit: 0, credit: c - d };
};
const impactLine = (lines, source, debit, credit, memo, branch) => {
  const value = impactSigned(debit, credit);
  if (!value.debit && !value.credit) return;
  lines.push({ account: impactAccount(source), source, ...value, memo, branch: branch || 'Company-wide' });
};
const impactMovement = (lines, source, amount, natural, memo, branch) => {
  const value = impactMoney(amount);
  if (!value) return;
  // natural is the account's natural direction: debit accounts increase with
  // a positive value, credit accounts increase with a positive value.
  const debit = natural === 'debit' ? value : 0, credit = natural === 'credit' ? value : 0;
  if (value > 0) impactLine(lines, source, debit, credit, memo, branch);
  else impactLine(lines, source, credit, debit, memo, branch);
};
const impactTrial = account => (erpJournal.trial || []).find(x => String(x.account_id) === String(account?.id));
const impactNatural = (account, row) => {
  if (!row) return 0;
  const raw = impactMoney(row.balance);
  return account?.normal_balance === 'credit' ? -raw : raw;
};
const impactDisplay = n => money(impactMoney(n));
function postingImpactPreview(title, lines, note = '') {
  const wrap = h('div', { className: 'posting-impact card' });
  if (!erpLedger.loaded || !erpJournal.loaded) {
    const loading = moduleLoading.has('ledger') || moduleLoading.has('journal');
    wrap.append(h('div', { className: 'posting-impact-head' }, h('div', {}, h('span', { className: 'eyebrow' }, 'POSTING MAP'), h('b', {}, title))),
      h('p', { className: 'msg' }, loading
        ? 'Loading ERP account balances and the journal register. Your import is unchanged; the account-impact preview will appear automatically when the map is ready.'
        : `ERP account balances are not loaded. ${erpLedger.error || erpJournal.error || 'Connect the ERP foundation and journal register to show the account-impact preview.'}`));
    return wrap;
  }
  const grouped = new Map();
  for (const line of lines) {
    const key = line.account?.id || `unmapped:${line.source}`;
    const x = grouped.get(key) || { ...line, debit: 0, credit: 0, branches: new Set() };
    x.debit += +line.debit || 0; x.credit += +line.credit || 0; x.branches.add(line.branch || 'Company-wide');
    grouped.set(key, x);
  }
  const rows = [...grouped.values()].map(x => {
    const before = impactNatural(x.account, impactTrial(x.account));
    const delta = impactMoney((x.account?.normal_balance === 'credit' ? x.credit - x.debit : x.debit - x.credit));
    return { ...x, before, delta, after: impactMoney(before + delta) };
  }).sort((a, b) => String(a.account?.code || a.source).localeCompare(String(b.account?.code || b.source)));
  const totalDebit = sum(rows.map(x => x.debit)), totalCredit = sum(rows.map(x => x.credit));
  const unmapped = rows.filter(x => !x.account), balanced = Math.abs(totalDebit - totalCredit) <= 0.005;
  const state = unmapped.length ? 'Mapping required' : balanced ? 'Mapped · balanced' : 'Out of balance';
  const head = h('div', { className: 'posting-impact-head' }, h('div', {}, h('span', { className: 'eyebrow' }, 'POSTING MAP'), h('b', {}, title), note ? h('p', {}, note) : []),
    h('div', { className: `posting-impact-total${unmapped.length || !balanced ? ' warn' : ' good'}` }, h('span', {}, state), h('strong', {}, `${impactDisplay(totalDebit)} / ${impactDisplay(totalCredit)}`)));
  const tableRows = rows.map(x => ({ ...x, accountLabel: x.account ? `${x.account.code} · ${x.account.name}` : `Unmapped · ${x.source}`,
    branchesLabel: [...x.branches].join(', ') }));
  wrap.append(head, table([['ERP account', x => x.accountLabel], ['Branch', x => x.branchesLabel], ['Debit', x => x.debit ? impactDisplay(x.debit) : '—', 1], ['Credit', x => x.credit ? impactDisplay(x.credit) : '—', 1], ['Before', x => impactDisplay(x.before), 1], ['After', x => impactDisplay(x.after), 1]], tableRows));
  if (unmapped.length) wrap.append(h('p', { className: 'msg' }, `${unmapped.length} account mapping${unmapped.length === 1 ? '' : 's'} is missing. Review ERP setup before importing.`));
  if (!balanced) wrap.append(h('p', { className: 'msg' }, `Debit and credit totals differ by ${impactDisplay(totalDebit - totalCredit)}. Resolve the difference before posting.`));
  return wrap;
}
function salesImpactLines(rows) {
  const out = [];
  for (const row of rows || []) for (const [channel, raw] of Object.entries(row.amounts || {})) {
    const grossAmount = impactMoney(raw), vat = vatOf(grossAmount), net = exVat(grossAmount);
    if (!grossAmount) continue;
    impactLine(out, 'LEGACY:sales-clearing:all', grossAmount, 0, 'Sales clearing', row.branch);
    impactLine(out, `LEGACY:sales-revenue:${channel}`, 0, net, `${channel} revenue`, row.branch);
    impactLine(out, 'ERP:output_vat', 0, vat, 'Output VAT', row.branch);
  }
  return out;
}
function salesDeltaImpactLines(changes) {
  const out = [];
  for (const row of changes || []) for (const [channel, raw] of Object.entries(row.deltaAmounts || {})) {
    const grossAmount = impactMoney(raw), vat = vatOf(grossAmount), net = exVat(grossAmount);
    if (!grossAmount) continue;
    impactMovement(out, 'LEGACY:sales-clearing:all', grossAmount, 'debit', 'Sales clearing adjustment', row.branch);
    impactMovement(out, `LEGACY:sales-revenue:${channel}`, net, 'credit', `${channel} revenue adjustment`, row.branch);
    impactMovement(out, 'ERP:output_vat', vat, 'credit', 'Output VAT adjustment', row.branch);
  }
  return out;
}
function bankImpactLines(entries, accountName) {
  const out = [], bankSource = `LEGACY:bank:${accountName}`;
  for (const e of entries || []) {
    const amount = impactMoney((+e.money_in || 0) || (+e.money_out || 0)); if (!amount) continue;
    const branch = e.site || 'Company-wide', key = (e.category || '').trim() || (e.money_in ? 'Legacy income' : 'Legacy expense');
    if (+e.money_in > 0) {
      impactLine(out, bankSource, amount, 0, `${e.type || 'Bank receipt'} · ${e.payee || ''}`, branch);
      impactLine(out, e.type === 'Cash deposit' ? 'LEGACY:sales-clearing:all' : `LEGACY:income:${key}`, 0, amount, e.category || e.type || 'Income', branch);
    } else {
      impactLine(out, `LEGACY:expense:${key}`, amount, 0, e.category || e.type || 'Expense', branch);
      impactLine(out, bankSource, 0, amount, `${e.type || 'Bank payment'} · ${e.payee || ''}`, branch);
    }
  }
  return out;
}
async function readReports(files) {
  await window.woflLoadXlsx();
  imp = { reports: [], picks: { branches: {}, channels: {} }, cash: {}, saved: [] };
  for (const file of files) {
    try {
      const book = XLSX.read(await file.arrayBuffer(), { type: 'array' });
      imp.reports.push({ file: file.name, ...books.salesReport(XLSX.utils.sheet_to_json(book.Sheets[book.SheetNames[0]], { header: 1 })) });
    } catch (e) { imp.reports.push({ file: file.name, error: e.message }); }
  }
  // the transactions already saved for these days, so they are not entered twice
  const days = imp.reports.flatMap(r => r.txns?.map(t => t.day) || []).sort();
  try {
    for (let from = 0; days.length; from += 1000) {
      const page = ok(await sb.from('cd_sales_txns').select('location,txn_no,day,channel,total,status').gte('day', days[0]).lte('day', days[days.length - 1]).order('id').range(from, from + 999));
      imp.saved.push(...page);
      if (page.length < 1000) break;
    }
  } catch (e) { imp.reports = [{ file: 'Saved transactions', error: e.message }]; }
  // Sales imports need the same ERP posting map as Journal and Reports.  The
  // screen is intentionally lazy-loaded for startup speed, so wait for its
  // account balances and trial balance here before drawing the import review.
  await ensureTabData('Sales');
  tab = 'Sales'; draw();
}
function salesImport() {
  const input = h('input', { type: 'file', multiple: true, accept: '.xlsx,.xls,.csv', hidden: true, onchange: () => input.files.length && readReports([...input.files]) });
  const zone = h('div', { className: 'card drop' }, h('b', {}, 'Drop POS transaction reports here'),
    h('div', { className: 'bar' }, h('button', { type: 'button', onclick: () => input.click() }, 'Choose files'), h('span', {}, 'One or more Excel files. Nothing is saved until you press Import.')), input);
  if (!imp) return [zone];
  if (imp.done) return [zone, h('p', { role: 'status' }, imp.done)];
  const saved = setup.import_map || {}, branches = salesBranches(), channels = setup.channels.map(c => c.name);
  const branchOf = location => !tracking() ? 'Main' : imp.picks.branches[location] || (branches.includes(saved.branches?.[location]) ? saved.branches[location] : books.matchName(location, branches, true));
  const channelOf = method => imp.picks.channels[method] || (channels.includes(saved.channels?.[method]) ? saved.channels[method] : books.matchName(method, channels));
  const good = imp.reports.filter(r => !r.error);
  const ask = (label, name, options, picks) => {
    const [el, i] = field(label, '', ['', ...options]);
    el.style.display = '';
    i.value = picks[name] || '';
    i.onchange = () => { picks[name] = i.value; draw(); };
    return el;
  };
  const unknown = [
    ...[...new Set(good.map(r => r.location))].filter(l => imp.picks.branches[l] || !branchOf(l)).map(l => ask(`Branch for "${l}"`, l, branches, imp.picks.branches)),
    ...[...new Set(good.flatMap(r => r.txns.map(t => t.method)))].filter(m => !m.includes('+')).filter(m => imp.picks.channels[m] || !channelOf(m)).map(m => ask(`Sales channel for "${m}"`, m, channels, imp.picks.channels))];
  // one group per location and date
  const groups = [], seen = new Set();
  const problems = imp.reports.filter(r => r.error).map(r => `${r.file}: ${r.error}`);
  for (const r of good) for (const day of [...new Set(r.txns.map(t => t.day))].sort()) {
    const key = r.location + '|' + day, txns = r.txns.filter(t => t.day === day);
    if (seen.has(key)) { problems.push(`${r.location}, ${nice(day)} is in two of these files. Keep one.`); continue; }
    seen.add(key);
    groups.push({ day, location: r.location, branch: branchOf(r.location), txns });
  }
  // the cash part of each "CASH + CARD" bill: the report does not give it
  const mixed = t => t.method.includes('+');
  const cardCh = channelOf('CARD'), cashCh = channelOf('CASH'), splits = [];
  for (const g of groups) {
    const old = sales.find(s => s.day === g.day && s.branch === g.branch);
    const same = groups.filter(x => x.day === g.day && x.branch === g.branch).flatMap(x => x.txns).filter(t => t.status === 'PAID');
    const only = same.filter(mixed).length === 1;
    g.count = g.txns.length;
    g.txns = g.txns.flatMap(t => {
      if (!mixed(t)) return [{ ...t, channel: channelOf(t.method) }];
      if (t.status !== 'PAID') return [{ ...t, channel: cardCh }];
      const k = g.location + '|' + t.txn_no;
      // what is already entered tells us the cash part, when it is the day's only such bill
      const rest = old && only ? cents2(cash(old) - sum(same.filter(x => x.method === 'CASH').map(x => x.total))) : -1;
      const before = imp.saved.find(s => s.location === g.location && s.txn_no === `${t.txn_no} (cash)`);
      const value = imp.cash[k] ?? (rest >= 0 && rest <= t.total ? rest : before ? +before.total : '');
      const valid = value !== '' && value >= 0 && value <= t.total;
      splits.push({ k, t, g, value, valid });
      return books.splitBill(t, valid ? +value : 0, cardCh, cashCh);
    });
    g.exists = books.sameTxns(g.txns, imp.saved.filter(s => s.location === g.location && s.day === g.day));
  }
  // what each Sales row will hold, against what it holds now
  const rows = new Map();
  for (const g of groups) {
    const key = g.day + '|' + g.branch, x = rows.get(key) || { day: g.day, branch: g.branch, location: [], amounts: {}, count: 0, skipped: 0, exists: true };
    x.location.push(g.location);
    x.exists = x.exists && g.exists;
    x.count -= g.txns.length - g.count; // a split bill is still one transaction
    for (const t of g.txns) {
      if (t.status !== 'PAID') { x.skipped++; continue; }
      x.count++; x.amounts[t.channel] = cents2((x.amounts[t.channel] || 0) + t.total);
    }
    rows.set(key, x);
  }
  const list = [...rows.values()].sort((a, b) => a.day.localeCompare(b.day) || String(a.branch).localeCompare(b.branch));
  const leftOut = [], status = x => {
    const old = sales.find(s => s.day === x.day && s.branch === x.branch);
    if (!x.branch) return 'Choose the branch';
    const unchanged = old && Math.abs(gross(old) - gross(x)) < 0.005 && channels.every(c => cents2(old.amounts[c] || 0) === cents2(x.amounts[c] || 0));
    if (old && x.exists) return 'Already exists'; // leaves any later corrections to the day alone
    if (splits.some(s => s.g.day === x.day && s.g.branch === x.branch && !s.valid)) return 'Enter the cash part';
    if (!old) return 'New';
    if (old.deposit_ref && cents2(cash(old)) !== cents2(cash(x))) {
      leftOut.push(`${x.branch}, ${nice(x.day)}: left out. Cash is already deposited (${money(cash(old))}) and the report says ${money(cash(x))}. To change it, delete the deposit in Bank first.`);
      return 'Cash deposited';
    }
    return unchanged ? 'Already entered: adds the transaction details' : `Replaces ${money(gross(old))}`;
  };
  for (const x of list) x.status = status(x);
  const rowOf = g => list.find(x => x.day === g.day && x.branch === g.branch);
  const fresh = groups.filter(g => !['Already exists', 'Cash deposited'].includes(rowOf(g)?.status));
  const freshCount = sum(fresh.map(g => g.count)), existing = sum(list.filter(x => x.status === 'Already exists').map(x => x.count));
  const splitInputs = splits.filter(s => rowOf(s.g)?.status !== 'Already exists').map(s => {
    const [el, i] = field(`Cash part of ${s.t.txn_no}, ${nice(s.g.day)} (bill ${money(s.t.total)})`, 'number');
    i.value = s.value;
    i.onchange = () => { imp.cash[s.k] = i.value === '' ? '' : +i.value; draw(); };
    return el;
  });
  const used = channels.filter(c => list.some(x => x.amounts[c]));
  const preview = table([['Date', x => nice(x.day)], ['Branch', x => x.branch || x.location.join(', ')], ['Transactions', x => x.count, 1],
    ...used.map(c => [c, x => x.amounts[c] ? money(x.amounts[c]) : '', 1]), ['Total', x => money(gross(x)), 1], ['Status', x => x.status]], list);
  const postingRows = list.filter(x => !['Already exists', 'Cash deposited'].includes(x.status));
  const postingPreview = postingRows.length ? postingImpactPreview('Sales import impact', salesImpactLines(postingRows), 'Each imported day posts gross sales to Sales clearing, net sales to the channel revenue account, and 5% output VAT to the VAT payable account.') : [];
  const skipped = sum(list.map(x => x.skipped));
  const msg = h('span', { className: 'msg', role: 'status' });
  const save = h('button', { type: 'button', className: 'main', disabled: !fresh.length || !!problems.length || groups.some(g => !g.branch || g.txns.some(t => !t.channel)) || list.some(x => x.status === 'Enter the cash part') }, `Import ${freshCount} transactions`);
  save.onclick = async () => {
    save.disabled = true; msg.textContent = 'Saving…';
    try {
      const { error } = await sb.rpc('cd_import_sales', { p: fresh.map(({ count, exists, ...g }) => ({ ...g, txns: g.txns.map(({ method, day, ...t }) => t) })) });
      if (error) throw error.code === 'PGRST202' ? new Error('Run cashdesk-db/app19.sql in the Cash Desk project first.') : error;
      // remember the choices, so the same names are not asked again
      const { branches: b, channels: c } = imp.picks;
      if (Object.keys(b).length || Object.keys(c).length) await saveSetup('import_map', { branches: { ...saved.branches, ...b }, channels: { ...saved.channels, ...c } });
      imp = { done: `Imported ${freshCount} transactions.` + (existing ? ` ${existing} already existed and were not entered again.` : '') + (leftOut.length ? ` ${leftOut.length} day(s) left out because the cash is already deposited.` : '') };
      await reload(); draw();
    } catch (e) { msg.textContent = e.message; save.disabled = false; }
  };
  return [zone, h('div', { className: 'card' }, h('b', {}, `Check before import: ${money(sum(list.map(gross)))}`),
    unknown.length ? h('div', { className: 'grid' }, unknown) : [],
    splitInputs.length ? [h('p', {}, 'These bills were paid partly in cash and partly by card. Check the cash part of each.'), h('div', { className: 'grid' }, splitInputs)] : [],
    existing ? h('p', { role: 'status' }, existing === sum(list.map(x => x.count)) ? `These transactions already exist (${existing}). There is nothing to import.` : `${existing} of these transactions already exist and will not be entered again.`) : [],
    [...problems, ...leftOut].map(p => h('p', { className: 'msg' }, p)),
    skipped ? h('p', { className: 'msg' }, `${skipped} transaction(s) not marked PAID are kept in the list but left out of the totals.`) : [],
    list.length ? preview : [],
    postingPreview,
    h('div', { className: 'bar' }, save, h('button', { type: 'button', onclick: () => { imp = null; draw(); } }, 'Cancel'), msg))];
}
// Talabat order report dropped on Settlements: matched to POS sales; day statements saved on request
let tal = null; // { orders, txns, picks, channel, done, error }
async function readTalabat(files) {
  await window.woflLoadXlsx();
  let file = files[0];
  try {
    let source = '';
    const all = new Map();
    for (file of files) {
    const text = await file.text(), card = text.startsWith('Main Merchant No');
    // the card report is plain tab-separated text; reading it as a workbook would treat =CONCATENATE as a formula
    let rows;
    if (card) rows = text.split(/\r?\n/).map(l => l.split('\t'));
    else { const book = XLSX.read(text, { type: 'string', raw: true }); rows = XLSX.utils.sheet_to_json(book.Sheets[book.SheetNames[0]], { header: 1 }); }
    const has = name => (rows[0] || []).some(c => String(c).includes(name));
    const kind = card ? 'Card' : has('Deliveroo commission') ? 'Deliveroo' : has('FOOD_GROSS_BASKET_AMOUNT') ? 'Careem' : has('order_nr') ? 'Noon' : 'Talabat';
      if (source && kind !== source) throw new Error('Drop one kind of report at a time.');
      source = kind;
      // weekly files overlap on their end dates: the same order is counted once
      for (const o of books[source.toLowerCase() + 'Report'](rows)) all.set([o.restaurant, o.id, o.day, o.time].join('|'), o);
    }
    const orders = [...all.values()];
    const days = orders.map(o => o.day).sort(), txns = [];
    // a day either side, for orders around midnight
    const shift = (d, n) => new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10);
    for (let from = 0; ; from += 1000) {
      const page = ok(await sb.from('cd_sales_txns').select('*').gte('day', shift(days[0], -1)).lte('day', shift(days[days.length - 1], 1)).order('id').range(from, from + 999));
      txns.push(...page);
      if (page.length < 1000) break;
    }
    tal = { orders, txns, source, picks: {}, answers: {}, channel: '' };
  } catch (e) { tal = { error: `${file.name}: ${e.message}` }; }
  tab = 'Settlements'; draw();
}
function talabatImport() {
  const input = h('input', { type: 'file', accept: '.csv,.xlsx,.xls', multiple: true, hidden: true, onchange: () => input.files.length && readTalabat([...input.files]) });
  const zone = h('div', { className: 'card drop' }, h('b', {}, 'Drop Talabat, Deliveroo, Careem, Noon or card reports here'),
    h('div', { className: 'bar' }, h('button', { type: 'button', onclick: () => input.click() }, 'Choose files'), h('span', {}, 'Orders are matched to your POS sales. Nothing is saved until you press Save.')), input);
  if (!tal) return [zone];
  const close = h('button', { type: 'button', onclick: () => { tal = null; draw(); } }, 'Close');
  if (tal.error || tal.done) return [zone, h('p', { role: 'status', className: tal.error ? 'msg' : '' }, tal.error || tal.done), close];
  const saved = setup.import_map || {}, branches = salesBranches(), channels = setup.channels.map(c => c.name);
  const branchOf = name => !tracking() ? 'Main' : tal.picks[name] || (branches.includes(saved.branches?.[name]) ? saved.branches[name] : books.matchName(books.terminalBranch(setup.assumptions, name) || name, branches, true));
  const name = tal.source, channel = tal.channel || channels.find(c => c.toLowerCase() === name.toLowerCase()) || channels.find(c => c.toLowerCase().includes(name.toLowerCase())) || '';
  // Careem has no "not worked out yet" mark, so its last day is held back until confirmed complete
  const lastDay = tal.orders.map(o => o.day).sort().pop(), held = d => name === 'Careem' && d.day === lastDay && !tal.lastComplete;
  // Keep the source report date separate from the POS date. Matching around
  // midnight may deliberately move the accounting day, but the reviewer must
  // still see both dates before accepting the import.
  const orders = tal.orders.map(o => ({ ...o, reportDay: o.day, branch: branchOf(o.restaurant) }));
  const choose = (label, value, options, set) => { const [el, i] = field(label, '', ['', ...options]); el.style.display = ''; i.value = value || ''; i.onchange = () => { set(i.value); draw(); }; return el; };
  const unknown = [...new Set(tal.orders.map(o => o.restaurant))].filter(n => name === 'Card' || tal.picks[n] || !branchOf(n)).map(n => choose(`Branch for "${n}"`, branchOf(n), branches, v => { tal.picks[n] = v; }));
  if (tal.channel || !channel) unknown.push(choose(`Sales channel for ${name}`, channel, channels, v => { tal.channel = v; }));
  const ready = channel && orders.every(o => o.branch);
  const { found, used } = books.matchOrders(orders, tal.txns, channel);
  const reviews = books.reviewMatches(found, used, tal.answers), waiting = reviews.filter(g => g.answer === undefined).length;
  const rejected = new Set(reviews.filter(g => g.answer === false).flatMap(g => g.orders));
  // a matched order belongs to the day the till recorded it, within the report's own dates
  const firstDay = tal.orders.map(o => o.day).sort()[0];
  for (const [o, x] of found) if (x.day >= firstDay && x.day <= lastDay) o.day = x.day;
  const posDays = new Set(tal.txns.map(x => x.day + '|' + x.branch));
  // card only: several swipes can pay one till sale
  const onDay = x => x.channel === channel && x.status === 'PAID' && orders.some(o => o.day === x.day && o.branch === x.branch);
  const split = name === 'Card' ? books.splitSwipes(orders.filter(o => !o.cancelled && !found.has(o)), tal.txns.filter(x => onDay(x) && !used.has(x))) : [];
  // card only: what is left but adds to the same total is offered as one group
  const inSplit = new Set(split.flatMap(g => [g.x, ...g.orders]));
  const groups = name === 'Card' ? books.groupLeftovers(orders.filter(o => !o.cancelled && !found.has(o) && !rejected.has(o) && !inSplit.has(o)), tal.txns.filter(x => onDay(x) && !used.has(x) && !inSplit.has(x))) : [];
  const accepted = groups.filter(g => tal.answers[g.key] === true), open = waiting + groups.filter(g => tal.answers[g.key] === undefined).length;
  const splitOf = new Map([...split, ...accepted].flatMap(g => g.orders.map(o => [o, g.x])));
  for (const g of split) used.add(g.x);
  for (const g of accepted) for (const x of g.sales) used.add(x);
  const matchedOrder = o => found.has(o) || splitOf.has(o);
  const why = o => {
    if (rejected.has(o)) return 'You rejected the suggested match';
    if (!posDays.has(o.day + '|' + o.branch)) return 'POS report not imported for this day';
    const same = tal.txns.filter(x => x.day === o.day && x.branch === o.branch && x.status === 'PAID' && x.channel !== channel && Math.abs(x.total - o.subtotal) < 0.005);
    if (near.has(o)) return `Check amount: POS ${near.get(o).txn_no} is ${money(near.get(o).total)}`;
    return same.length ? `Same amount rung as ${same.map(x => `${x.channel} ${x.txn_no}`).join(', ')}` : 'No POS sale with this amount';
  };
  const missing = orders.filter(o => !o.cancelled && !matchedOrder(o));
  const otherChannel = orders.filter(o => found.has(o) && found.get(o).channel !== channel);
  // this aggregator's sales in the POS that the report does not have
  const extra = tal.txns.filter(x => x.channel === channel && x.status === 'PAID' && !used.has(x) && orders.some(o => o.day === x.day && o.branch === x.branch));
  const near = books.nearAmounts(missing, extra);
  const days = new Map();
  for (const o of orders) {
    const k = o.day + '|' + o.branch, d = days.get(k) || { day: o.day, branch: o.branch, count: 0, matched: 0, gross: 0, commission: 0, net: 0, pending: 0, missing: 0 };
    d.pending += o.pending ? 1 : 0;
    if (!o.cancelled) { d.count++; d.gross += o.subtotal; if (matchedOrder(o)) d.matched++; else d.missing++; }
    d.commission += o.commission; d.net += o.net;
    days.set(k, d);
  }
  const list = [...days.values()].sort((a, b) => a.day.localeCompare(b.day) || String(a.branch).localeCompare(b.branch));
  // Sales follow the report: the day's Talabat figure becomes the report's total; what differs is listed
  for (const d of list) {
    const mine = x => x.day === d.day && x.branch === d.branch, row = sales.find(mine), lines = [];
    const line = (reason, ref, time, pos, talabat) => lines.push({ reason, ref, time, pos: cents2(pos), talabat: cents2(talabat) });
    const loose = missing.filter(mine), spare = extra.filter(mine), cancelled = orders.filter(o => o.cancelled && mine(o));
    const mins = t => +t.slice(0, 2) * 60 + +t.slice(3, 5);
    for (const x of spare) {
      const c = cancelled.findIndex(o => Math.abs(o.subtotal - x.total) < 0.005);
      const near = loose.findIndex(o => Math.abs(mins(o.time) - mins(x.time || '00:00')) <= 15);
      if (c >= 0) { cancelled.splice(c, 1); line(`Cancelled by ${name}`, x.txn_no, x.time, x.total, 0); }
      else if (near >= 0 && +x.total) { const [o] = loose.splice(near, 1); line('Amount differs', `${x.txn_no} / ${o.id}`, o.time, x.total, o.subtotal); }
      else line(`In POS, not in ${name}`, x.txn_no, x.time, x.total, 0);
    }
    for (const o of loose) line('Not in POS', o.id, o.time, 0, o.subtotal);
    const pos = c => sum(tal.txns.filter(x => mine(x) && x.status === 'PAID' && x.channel === c).map(x => +x.total));
    const moved = {};
    let apart = 0;
    for (const o of orders.filter(o => mine(o) && found.has(o))) {
      const x = found.get(o);
      if (Math.abs(x.total - o.subtotal) > 0.005) line('Rung after discount', x.txn_no, x.time, x.total, o.subtotal);
      // rung on a day outside this report: already in that day's sales, so not added again
      if (x.day !== o.day) { apart += +x.total; continue; }
      if (x.channel === channel) continue;
      // the aggregator's own dine out, and cash already deposited, stay where they were rung
      if (x.channel.toLowerCase().includes(name.toLowerCase()) || (/^cash$/i.test(x.channel) && row?.deposit_ref)) apart += +x.total;
      else { moved[x.channel] = (moved[x.channel] || 0) + +x.total; line(`Keyed under ${x.channel}`, x.txn_no, x.time, x.total, o.subtotal); }
    }
    for (const o of orders.filter(o => mine(o) && o.paidCancel)) line('Cancelled but paid', o.id, o.time, found.get(o)?.total || 0, o.subtotal);
    d.lines = lines;
    // only days with a POS import are changed; worked from the till figures, so saving twice is safe
    if (!row || d.pending || held(d) || !posDays.has(d.day + '|' + d.branch)) continue;
    const amounts = { ...row.amounts, [channel]: cents2(Math.max(0, d.gross - apart)) };
    for (const [c, v] of Object.entries(moved)) amounts[c] = cents2(pos(c) - v);
    d.row = row; d.amounts = amounts; d.change = cents2(gross({ amounts }) - gross(row));
  }
  const save = list.filter(d => !d.pending && !held(d)), had = d => statements.find(x => x.day === d.day && x.branch === d.branch && x.channel === channel);
  // Keep the posting map focused on real changes. A matched day still has a
  // `row` and `amounts`, but when every channel is unchanged its delta map is
  // empty; rendering that empty set as a journal produced the misleading
  // “Mapped · balanced 0.00 / 0.00” card.
  const deltaRows = list.filter(d => d.row && d.amounts).map(d => ({ ...d, deltaAmounts: Object.fromEntries([...new Set([...Object.keys(d.row.amounts || {}), ...Object.keys(d.amounts || {})])].map(c => [c, cents2((d.amounts[c] || 0) - (d.row.amounts[c] || 0))]).filter(([, v]) => v)) })).filter(d => Object.keys(d.deltaAmounts).length);
  const settlementImpactLines = salesDeltaImpactLines(deltaRows);
  const aggregatorImpact = settlementImpactLines.length ? postingImpactPreview(`${name} sales adjustment`, settlementImpactLines, 'Only matched POS sales that change during settlement are shown. The settlement statement is reconciliation evidence; this is the mapped ERP movement expected for the sales adjustment. Retained legacy rows stay preserved.') : [];
  const noAdjustment = list.some(d => d.row && d.amounts) && !settlementImpactLines.length
    ? h('p', { className: 'hint' }, `No mapped ERP sales adjustment is required: all matched ${name} POS sales are unchanged. The settlement statement remains available as reconciliation evidence; retained legacy rows were not modified.`)
    : [];
  const msg = h('span', { className: 'msg', role: 'status' });
  const go = h('button', { type: 'button', className: 'main', disabled: !ready || !save.length || !!open, onclick: async () => {
    go.disabled = true; msg.textContent = 'Saving…';
    try {
      ok(await sb.from('cd_statements').upsert(save.map(d => ({ day: d.day, branch: d.branch, channel, gross: cents2(d.gross), commission: cents2(d.commission), other: cents2(d.gross - d.commission - d.net), variances: d.lines,
        notes: `${name} report: ${d.matched} of ${d.count} orders matched to POS` })), { onConflict: 'day,channel,branch' }));
      for (const d of save.filter(d => d.row)) ok(await sb.from('cd_sales').update({ amounts: d.amounts }).eq('id', d.row.id));
      if (Object.keys(tal.picks).length) await saveSetup('import_map', { ...saved, branches: { ...saved.branches, ...tal.picks } });
      tal = { done: `Saved ${save.length} day statements.` };
      await reload(); draw();
    } catch (e) { msg.textContent = /variances/.test(e.message) ? 'Run cashdesk-db/app20.sql in the Cash Desk project first.' : e.message; go.disabled = false; }
  } }, open ? `Accept or reject ${open} match${open === 1 ? '' : 'es'} to save` : `Save ${save.length} days and update sales`);
  const exportMatch = h('button', { type: 'button', onclick: async () => {
    exportMatch.disabled = true;
    try {
      const days = list.map(d => d.day).sort(), [from, to] = [days[0], days[days.length - 1]];
      const report = books.matchReport(name, orders.filter(o => !o.cancelled), found, missing.map(o => [o, why(o)]), extra, nice, [...split, ...accepted]);
      await window.woflExcel({ ...report, title: `${name} matching · ${nice(from)} to ${nice(to)}`, file: `${name}_matching_${from}_to_${to}` });
    } catch (e) { msg.textContent = `Could not create the file: ${e.message}`; }
    exportMatch.disabled = false;
  } }, 'Export to Excel');
  const orderCols = [['Report date', o => nice(o.reportDay || o.day)], ['POS date', o => nice(o.day)], ['Time', o => o.time], ['Branch', o => o.branch || o.restaurant], ['Order ID', o => o.id], ['Aggregator', o => money(o.subtotal), 1]];
  const block = (title, rows, cols) => rows.length ? h('details', {}, h('summary', {}, `${title} (${rows.length})`), table(cols, rows)) : [];
  const count = orders.filter(o => !o.cancelled).length;
  // a branch day with no till sales at all cannot be matched: say so once, instead of listing every order as a difference
  const noPos = o => !posDays.has(o.day + '|' + o.branch), waitingPos = missing.filter(noPos), exceptions = missing.filter(o => !noPos(o));
  const gaps = list.filter(d => waitingPos.some(o => o.day === d.day && o.branch === d.branch));
  // till sales far apart are a weak reason to believe they were one card charge
  const farApart = g => { const t = [...g.note.matchAll(/(\d\d):(\d\d) /g)].map(m => +m[1] * 60 + +m[2]); return t.length > 1 ? Math.max(...t) - Math.min(...t) : 0; };
  // what is left unmatched on each side of a branch day; within AED 1 the day's money agrees
  const balance = d => {
    const mine = x => x.day === d.day && x.branch === d.branch, a = missing.filter(mine), b = extra.filter(mine);
    if (!posDays.has(d.day + '|' + d.branch)) return 'No POS sales imported';
    if (!a.length && !b.length) return 'All matched';
    const gap = cents2(sum(a.map(o => o.subtotal)) - sum(b.map(x => +x.total)));
    return Math.abs(gap) <= 1 ? 'Totals balance' : `Check: ${money(gap)}`;
  };
  return [zone, h('div', { className: 'card' }, h('b', {}, `${found.size + splitOf.size} of ${count - (ready ? waitingPos.length : 0)} orders matched to POS sales${ready && waitingPos.length ? `, ${waitingPos.length} waiting for a POS import` : ''}`),
    ...(ready ? gaps.map(d => { const mine = waitingPos.filter(o => o.day === d.day && o.branch === d.branch); return h('p', { className: 'recon-warn', role: 'alert' },
      `${d.branch}, ${nice(d.day)}: no POS sales imported, so ${mine.length} orders (${money(sum(mine.map(o => o.subtotal)))}) cannot be matched. Import that POS report first, then drop this file again. Saving now would leave this day’s sales unchanged.`); }) : []),
    unknown.length ? h('div', { className: 'grid' }, unknown) : [],
    ready ? [
      table([['Date', d => nice(d.day)], ['Branch', d => d.branch], ['Orders', d => d.count, 1], ['Matched', d => d.matched, 1], ['Not matched', d => d.missing || '', 1], ['Unmatched totals', balance], ['Gross', d => money(d.gross), 1], ['Commission', d => money(d.commission), 1], ['Net', d => money(d.net), 1], ['Sales change', d => d.change ? money(d.change) : '', 1],
        ['Status', d => held(d) ? 'Not saved: last day in the file' : d.pending ? `Not saved: ${d.pending} orders not yet worked out by Talabat` : !posDays.has(d.day + '|' + d.branch) ? 'Sales will not update' : had(d) ? 'Replaces the saved statement' : 'New']], list),
      aggregatorImpact,
      noAdjustment,
      exceptions.length ? h('details', { open: exceptions.length <= 20 }, h('summary', {}, `${name} orders not found in POS (${exceptions.length})`), table([...orderCols, ['Why', why]], exceptions)) : [],
      block('Split payments to review', split, [['Date', g => nice(g.x.day)], ['Branch', g => g.x.branch], ['Transaction', g => g.x.txn_no], ['Order IDs', g => g.orders.map(o => o.id).join(', ')], ['Swipes', g => g.orders.map(o => money(o.subtotal)).join(' + ')], ['POS amount', g => money(g.x.total), 1]]),
      block(`POS ${name} sales not in this report`, extra, [['Date', x => nice(x.day)], ['Time', x => x.time], ['Branch', x => x.branch], ['Transaction', x => x.txn_no], ['Amount', x => money(x.total), 1]]),
      block('Matched, but under another channel in POS', otherChannel, [...orderCols, ['Transaction', o => found.get(o).txn_no], ['POS channel', o => found.get(o).channel]]),
      reviews.length ? h('details', { open: true }, h('summary', {}, `Split or combined card payments (${reviews.length}, ${waiting} to decide)`),
        table([['Date', g => nice(g.orders[0].day)], ['Branch', g => g.orders[0].branch], ['Order ID', g => g.orders.map(o => o.id).join(', ')], ['Amount', g => money(sum(g.orders.map(o => o.subtotal))), 1], ['How it matched', g => farApart(g) > 30 ? h('span', {}, g.note, h('b', { className: 'recon-far' }, ` Sales are ${Math.floor(farApart(g) / 60)}h ${farApart(g) % 60}m apart: check the receipts.`)) : g.note],
          ['Your decision', g => h('div', { className: 'bar' }, ...[true, false].map(yes => h('button', { type: 'button', className: g.answer === yes ? 'main' : '', ariaPressed: String(g.answer === yes),
            onclick: () => { tal.answers[g.key] = yes; draw(); } }, yes ? 'Accept' : 'Reject')))]], reviews)) : [],
      groups.length ? h('details', { open: true }, h('summary', {}, `Same total, but charges cannot be tied to bills (${groups.length})`),
        table([['Date', g => nice(g.x.day)], ['Branch', g => g.x.branch], ['Card charges', g => g.orders.map(o => money(o.subtotal)).join(' + ')], ['POS bills', g => g.sales.map(x => `${x.txn_no}: ${money(x.total)}`).join(', ')], ['Total', g => money(g.x.total), 1],
          ['Your decision', g => h('div', { className: 'bar' }, ...[true, false].map(yes => h('button', { type: 'button', className: tal.answers[g.key] === yes ? 'main' : '', ariaPressed: String(tal.answers[g.key] === yes),
            onclick: () => { tal.answers[g.key] = yes; draw(); } }, yes ? 'Accept' : 'Reject')))]], groups)) : [],
      h('details', { open: true }, h('summary', {}, `Matching evidence (${found.size + splitOf.size})`), table([...orderCols, ['POS transaction', o => found.get(o)?.txn_no || splitOf.get(o)?.txn_no || 'Split swipe'], ['POS amount', o => money(found.get(o)?.total || splitOf.get(o)?.total || 0), 1], ['POS time', o => found.get(o)?.time || splitOf.get(o)?.time || '']], orders.filter(o => found.has(o) || splitOf.has(o)))),
    ] : h('p', { className: 'msg' }, 'Choose the branch and channel to see the matching.'),
    name === 'Careem' ? h('label', { className: 'pick' }, h('input', { type: 'checkbox', checked: !!tal.lastComplete, onchange: e => { tal.lastComplete = e.target.checked; draw(); } }), `${nice(lastDay)} is complete: the report was downloaded after that day ended`) : [],
    h('div', { className: 'bar' }, go, ready ? exportMatch : [], close, msg))];
}
// the transactions behind one Sales row
function salesLines(row) {
  const box = h('div');
  (async () => {
    const { data } = await sb.from('cd_sales_txns').select('*').eq('day', row.day).eq('branch', row.branch).order('time').order('txn_no').range(0, 1999);
    if (!data?.length) return;
    const total = sum(data.filter(t => t.status === 'PAID').map(t => t.total));
    const paidOnly = t => t.status === 'PAID';
    box.append(h('h3', {}, `${data.length} transactions · ${money(total)} incl. VAT · VAT ${money(vatOf(total))} · ${money(exVat(total))} excl. VAT`),
      Math.abs(total - gross(row)) > 0.005 ? h('p', { className: 'msg' }, `The saved total is ${money(gross(row))}: it was changed by hand after the import.`) : '',
      table([['Time', t => t.time], ['Transaction', t => t.txn_no], ['Channel', t => t.channel], ['Discount', t => +t.discount ? money(t.discount) : '', 1],
        ['Excl. VAT', t => paidOnly(t) ? money(exVat(+t.total)) : '', 1], ['VAT 5%', t => paidOnly(t) ? money(vatOf(+t.total)) : '', 1], ['Total', t => money(t.total), 1], ['Status', t => t.status], ['Cashier', t => t.cashier], ['Location', t => t.location]], data));
  })();
  return box;
}
// bank statement dropped on Bank: compared with the portal, reviewed and edited here, saved only on Import
let stm = null; // { file, account, data, rows, done, error }
async function readStatement(file) {
  await window.woflLoadXlsx();
  try {
    const book = XLSX.read(await file.arrayBuffer(), { type: 'array', raw: true });
    const data = books.bankStatement(XLSX.utils.sheet_to_json(book.Sheets[book.SheetNames[0]], { header: 1, raw: false, defval: '' }));
    stm = { file: file.name, account: setup.accounts[0].name, data };
    compareStatement();
  } catch (e) { stm = { error: e.message }; }
  draw();
}
function compareStatement() {
  const mine = bank.filter(b => b.account === stm.account), m = books.matchStatement(stm.data.lines, mine);
  const vendors = (suppliers || []).filter(v => v.active !== false), channels = setup.channels.map(c => c.name);
  stm.used = m.used;
  stm.rows = m.rows.map(r => ({ ...r, include: r.status === 'new', entryNew: books.suggestEntry(r.line, bank, vendors, channels) }));
}
function statementImport() {
  const input = h('input', { type: 'file', accept: '.xls,.xlsx,.csv', hidden: true, onchange: () => input.files.length && readStatement(input.files[0]) });
  const zone = h('div', { className: 'card drop' }, h('b', {}, 'Drop a bank statement here'),
    h('div', { className: 'bar' }, h('button', { type: 'button', onclick: () => input.click() }, 'Choose file'), h('span', {}, 'Excel statement from the bank. Nothing is saved until you press Import.')), input);
  if (!stm) return [zone];
  if (stm.done || stm.error) return [zone, h('p', { role: 'status', className: stm.error ? 'msg' : '' }, stm.done || stm.error)];
  const { data, rows } = stm, days = data.lines.map(l => l.day).sort(), first = days[0], last = days.at(-1);
  const [al, account] = field(`Account for statement ${data.number}`, '', setup.accounts.map(a => a.name));
  account.value = stm.account; account.onchange = () => { stm.account = account.value; compareStatement(); draw(); };
  const fresh = rows.filter(r => r.include), known = rows.filter(r => !r.include);
  const opening = +setup.accounts.find(a => a.name === stm.account).opening;
  const value = e => (+e.money_in || 0) - (+e.money_out || 0);
  const mine = bank.filter(b => b.account === stm.account);
  const totals = h('p', { className: 'big' }), check = h('p'), impactBox = h('div'), msg = h('span', { className: 'msg', role: 'status' });
  const button = h('button', { type: 'button', className: 'main' });
  const sumUp = () => {
    const list = rows.filter(r => r.include).map(r => r.entryNew), after = opening + sum(mine.filter(b => b.day <= last).map(value)) + sum(list.map(value));
    totals.textContent = `${list.length} to import · In ${money(sum(list.map(e => e.money_in)))} · Out ${money(sum(list.map(e => e.money_out)))}`;
    const gap = Math.round((after - data.closing) * 100) / 100, start = Math.round((opening + sum(mine.filter(b => b.day < first).map(value)) - data.opening) * 100) / 100;
    check.textContent = `After import the portal balance on ${nice(last)} is ${money(after)}; the statement says ${money(data.closing)}. ` + (gap ? `Difference ${money(gap)}` + (start ? `, of which ${money(start)} was already there before ${nice(first)}.` : '.') : 'They agree.');
    check.className = gap ? 'msg' : '';
    button.textContent = `Import ${list.length} entries`; button.disabled = !list.length;
    impactBox.replaceChildren(postingImpactPreview('Bank statement impact', bankImpactLines(list, stm.account), 'Bank receipts debit the selected bank account; payments credit it. The opposite side follows Cash deposit, income, or expense mapping from the imported row.'));
  };
  const edit = r => {
    const e = r.entryNew;
    const text = (key, type, width) => { const i = h('input', { type, ariaLabel: key, value: e[key] ?? '' }); if (type === 'number') i.step = '0.01'; i.style.width = width; i.oninput = () => { e[key] = type === 'number' ? +i.value || null : i.value; sumUp(); }; return i; };
    const pick = (key, names) => { const el = h('select', { ariaLabel: key }, [...new Set(['', ...names, e[key] || ''])].map(n => new Option(n, n))); el.value = e[key] || ''; el.onchange = () => { e[key] = el.value; }; return el; };
    const payee = text('payee', 'text', '180px'); payee.setAttribute('list', 'stm-payees');
    return h('tr', {}, [text('day', 'date', '140px'), pick('type', setup.types.filter(t => t.dir === 'Either' || t.dir === (r.line.into ? 'In' : 'Out')).map(t => t.name)),
      pick('category', [...active(setup.categories), ...setup.channels.map(c => c.name)]), payee, text(r.line.into ? 'money_in' : 'money_out', 'number', '110px'),
      h('span', {}, r.line.into ? 'In' : 'Out'), pick('site', active(setup.sites)), text('ref', 'text', '140px'), text('notes', 'text', '260px'),
      h('button', { type: 'button', onclick: () => { r.include = false; draw(); } }, 'Delete')].map(x => h('td', {}, x)));
  };
  const state = { matched: 'Already in the portal', likely: 'Looks already entered (no matching reference)', differs: 'In the portal with a different amount: check', new: 'Deleted from this import' };
  const amount = l => `${l.into ? '+' : '-'}${money(l.into || l.out)}`;
  const inFile = mine.filter(b => b.day >= first && b.day <= last && !stm.used.has(b));
  button.onclick = async () => {
    const list = rows.filter(r => r.include).map(r => r.entryNew);
    const bad = list.find(e => !e.day || !e.type || !(+(e.money_in || e.money_out) > 0));
    if (bad) { msg.textContent = `Enter date, type and amount for ${bad.notes}.`; return; }
    button.disabled = true; msg.textContent = 'Saving…';
    try {
      // the other user may have entered some of these since the file was read
      const had = new Set(bank.map(b => b.id));
      await reload();
      const added = bank.filter(b => !had.has(b.id) && b.account === stm.account);
      if (added.length) { compareStatement(); draw(); alert('New bank entries were saved by someone else. The statement was compared again: please check and import.'); return; }
      ok(await sb.from('cd_bank').insert(list.map(e => ({ day: e.day, account: stm.account, type: e.type, category: e.category || null, site: e.site || null, payee: e.payee || null,
        money_in: e.money_in || null, money_out: e.money_out || null, stmt_date: e.day, ref: e.ref || null, notes: e.notes || null }))).select('id'));
      stm = { done: `Imported ${list.length} bank entries.` };
      await reload(); draw();
    } catch (e) { msg.textContent = e.message; button.disabled = false; }
  };
  sumUp();
  return [zone, h('div', { className: 'card' }, h('b', {}, `${stm.file}: ${data.lines.length} lines, ${nice(first)} to ${nice(last)}`), h('div', { className: 'grid' }, al), totals, check),
    impactBox,
    h('datalist', { id: 'stm-payees' }, (suppliers || []).map(v => new Option(v.name))),
    fresh.length ? h('div', { className: 'card scroll' }, h('table', {}, h('thead', {}, h('tr', {}, ['Date', 'Type', 'Channel / account', 'Payee', 'Amount', '', 'Site', 'Ref', 'Notes', ''].map(c => h('th', {}, c)))), h('tbody', {}, fresh.map(edit)))) : h('p', {}, 'Nothing new to import.'),
    h('div', { className: 'bar' }, button, h('button', { type: 'button', onclick: () => { stm = null; draw(); } }, 'Cancel'), msg),
    h('details', {}, h('summary', {}, `${known.length} line(s) not being imported`), table([['Date', r => nice(r.line.day)], ['Statement', r => r.line.desc], ['Amount', r => amount(r.line), 1], ['Why', r => state[r.status]],
      ['Portal entry', r => r.entry ? `${nice(r.entry.day)} · ${money(+r.entry.money_in || +r.entry.money_out)} · ${r.entry.payee || r.entry.type}` : ''],
      ['', r => h('button', { type: 'button', onclick: () => { r.include = true; draw(); } }, 'Import anyway')]], known)),
    inFile.length ? h('details', {}, h('summary', {}, `${inFile.length} portal entry(ies) in these dates that are not on the statement`),
      table([['Date', r => nice(r.day)], ['Type', r => r.type], ['Payee / notes', r => r.payee || r.notes || ''], ['In', r => r.money_in && money(r.money_in), 1], ['Out', r => r.money_out && money(r.money_out), 1]], inFile)) : ''];
}

// files can be dropped anywhere on the Sales tab; elsewhere a stray drop must not leave the app
for (const type of ['dragover', 'drop']) addEventListener(type, e => {
  if (![...e.dataTransfer?.types || []].includes('Files')) return;
  e.preventDefault();
  if (type !== 'drop' || !setup || !e.dataTransfer.files.length) return;
  if (tab === 'Sales') readReports([...e.dataTransfer.files]);
  if (tab === 'Bank') readStatement(e.dataTransfer.files[0]);
  if (tab === 'Settlements' && statements) readTalabat([...e.dataTransfer.files]);
  if (tab === 'Procurement') readProcurementBillPdfs([...e.dataTransfer.files]);
});

// a list with ticks to delete several entries at once
const ticks = { cd_bank: new Set(), cd_sales: new Set() }, showAll = {};
function tickList({ name, all: entries, latest, cols, totals, warning, locked = () => false, rowActions, voidEntries = false }) {
  const chosenIds = ticks[name], info = h('span'), warn = h('p', { className: 'msg' }), msg = h('span', { className: 'msg', role: 'status' });
  const all = h('button', { type: 'button' }), del = h('button', { type: 'button' });
  const search = h('input', { type: 'search', placeholder: 'Filter every column…', ariaLabel: `Filter ${name}` });
  const sortBy = h('select', { ariaLabel: `Sort ${name}` }, cols.map((c, i) => new Option(`Sort by ${c[0]}`, String(i))));
  const direction = h('button', { type: 'button' }, 'Ascending'), count = h('span', { className: 'table-count' }), exportBox = h('span', { className: 'table-export' });
  const listHost = h('div'), show = h('button', { type: 'button' });
  let query = '', sort = 0, sorting = false, descending = false, rows = [], visibleRows = [], openRows = [], boxes = new Map();
  const textFor = row => cols.map(c => cellText(c[1](row))).join(' ').toLowerCase();
  const compare = (a, b) => {
    const c = cols[sort], av = reportCell(c, a), bv = reportCell(c, b);
    if (typeof av === 'number' && typeof bv === 'number') return av - bv;
    return String(av).localeCompare(String(bv), undefined, { numeric: true, sensitivity: 'base' });
  };
  const update = () => {
    const chosen = entries.filter(r => chosenIds.has(r.id)), shownChosen = openRows.filter(r => chosenIds.has(r.id));
    info.textContent = chosen.length ? `${chosen.length} selected · ${totals(chosen)}` : '';
    warn.textContent = warning(chosen, visibleRows);
    all.textContent = openRows.length && shownChosen.length === openRows.length ? 'Clear selection' : 'Select all shown';
    del.textContent = voidEntries ? 'Void selected' : 'Delete selected'; del.disabled = !chosen.length;
    count.textContent = `${visibleRows.length} of ${rows.length}`;
  };
  all.onclick = () => {
    const on = openRows.some(r => !chosenIds.has(r.id));
    for (const r of openRows) { on ? chosenIds.add(r.id) : chosenIds.delete(r.id); if (boxes.get(r.id)) boxes.get(r.id).checked = on; }
    update();
  };
  del.onclick = async () => {
    if (!del.textContent.startsWith('Tap again')) { del.textContent = `Tap again to ${voidEntries ? 'void' : 'delete'} ${chosenIds.size}`; return; }
    del.disabled = true; msg.textContent = voidEntries ? 'Voiding…' : 'Deleting…';
    try {
      const ids = [...chosenIds];
      const reason = voidEntries ? prompt('Reason for voiding the selected records:') : null;
      if (voidEntries && !reason?.trim()) { del.disabled = false; del.textContent = `Void selected`; return; }
      for (let from = 0; from < ids.length; from += 500) {
        if (voidEntries) ok(await sb.rpc('cd_void_entries', { p_table: name, p_ids: ids.slice(from, from + 500), p_reason: reason.trim() }));
        else ok(await sb.from(name).delete().in('id', ids.slice(from, from + 500)));
      }
      chosenIds.clear(); await reload(); draw();
    } catch (e) { await reload(); draw(); alert(e.message); }
  };
  const tick = r => {
    const b = h('input', { type: 'checkbox', checked: chosenIds.has(r.id), disabled: locked(r), ariaLabel: 'Select this entry', onclick: e => e.stopPropagation(),
      onchange: () => { b.checked ? chosenIds.add(r.id) : chosenIds.delete(r.id); update(); } });
    b.style.cssText = 'width:22px;min-height:22px;margin:0 8px 0 0;vertical-align:middle';
    boxes.set(r.id, b);
    return b;
  };
  const render = () => {
    rows = (showAll[name] ? [...entries] : entries.slice(-latest)).reverse();
    visibleRows = rows.filter(r => !query || textFor(r).includes(query));
    if (sorting) visibleRows.sort((a, b) => { const result = compare(a, b); return descending ? -result : result; });
    openRows = visibleRows.filter(r => !locked(r));
    for (const id of chosenIds) if (!entries.some(r => r.id === id)) chosenIds.delete(id);
    boxes = new Map();
    const [first, ...rest] = cols;
    listHost.replaceChildren(table([[first[0], r => [tick(r), first[1](r)]], ...rest, ...(rowActions ? [['', rowActions]] : [])], visibleRows, draw));
    exportBox.replaceChildren();
    if (typeof window.woflExportButtons === 'function') window.woflExportButtons(exportBox,
      () => reportForTable(name === 'cd_sales' ? 'Sales transactions' : 'Banking transactions', name, cols, visibleRows));
    show.textContent = showAll[name] ? `Show latest ${latest}` : `Show all ${entries.length}`;
    update();
  };
  search.oninput = () => { query = search.value.trim().toLowerCase(); render(); };
  sortBy.onchange = () => { sort = +sortBy.value; sorting = true; render(); };
  direction.onclick = () => { descending = !descending; direction.textContent = descending ? 'Descending' : 'Ascending'; render(); };
  show.onclick = () => { showAll[name] = !showAll[name]; render(); };
  render();
  return [h('div', { className: 'card' }, h('div', { className: 'table-tools' }, search, sortBy, direction, entries.length > latest ? show : '', count, exportBox), h('div', { className: 'bar' }, all, del, info, msg), warn), listHost];
}

const write = async (name, row, id) => {
  const res = ok(await (id ? sb.from(name).update(row).eq('id', id) : sb.from(name).insert(row)).select('id'));
  if (!res.length) throw new Error('This entry no longer exists. Reload the page.');
};

// the duplicate's Petty Cash record is archived and points to the kept one; Cash Desk entries are renamed
async function mergeVendor(keep, drop) {
  const from = linked(drop), to = linked(keep);
  if (from && to && from.id !== to.id) {
    const res = ok(await pc.from('vendors').update({ merged_into: to.id, active: false }).eq('id', from.id).select('id'));
    if (!res.length) throw new Error('Sign in on the Admin page as admin, then merge again.');
    ok(await pc.from('vendors').update({ merged_into: to.id }).eq('merged_into', from.id));
  }
  ok(await sb.rpc('cd_merge_vendor', { p_keep: keep.name, p_drop: drop.name }));
  if (from && !to) {
    ok(await sb.from('cd_suppliers').update({ petty_id: from.id }).eq('name', keep.name));
    await send(keep, from);
  }
}
function mergeBox(keep) {
  const others = [...suppliers, ...(petty || []).filter(v => !suppliers.some(s => linked(s) === v)).map(v => ({ name: v.name, petty_id: v.id }))].filter(s => s.name !== keep.name);
  const [l, pick] = field('Duplicate to merge into ' + keep.name, '', ['', ...others.map(s => s.name).sort()]), msg = h('span', { className: 'msg' });
  const go = h('button', { type: 'button', onclick: async () => {
    const drop = others.find(s => s.name === pick.value);
    if (!drop) return;
    if (!petty) { msg.textContent = 'Sign in on the Admin page first.'; return; }
    if (go.textContent !== 'Tap again to merge') { go.textContent = 'Tap again to merge'; msg.textContent = 'This cannot be undone.'; return; }
    go.disabled = true;
    try { await mergeVendor(keep, drop); await reload(); draw(); } catch (e) { msg.textContent = e.message; go.disabled = false; }
  } }, 'Merge');
  pick.onchange = () => { go.textContent = 'Merge'; msg.textContent = ''; };
  return h('details', { className: 'card' }, h('summary', {}, 'Merge duplicate'), l, h('div', { className: 'bar' }, go, msg));
}
function pettyPurchases(vendor) {
  const own = linked(vendor), box = h('div', {});
  if (!own) return box;
  const ids = pettyAll.filter(v => v.id === own.id || v.merged_into === own.id).map(v => v.id);
  (async () => {
    const rows = [];
    for (let from = 0; ; from += 1000) {
      const page = ok(await pc.from('transactions').select('uid,txn_date,invoice_number,category,vat_amount,amount').in('vendor_id', ids).eq('type', 'expense').is('deleted_at', null).order('txn_date', { ascending: false }).order('uid').range(from, from + 999));
      rows.push(...page); if (page.length < 1000) break;
    }
    box.append(h('h3', {}, `Petty cash purchases: ${money(sum(rows.map(r => r.amount)))}`), table([['Date', r => nice(r.txn_date)], ['Invoice', r => r.invoice_number], ['Category', r => r.category], ['VAT', r => money(r.vat_amount), 1], ['Amount', r => money(r.amount), 1]], rows));
  })().catch(e => box.append(h('p', { className: 'msg' }, 'Petty cash purchases did not load: ' + e.message)));
  return box;
}

// search box over a drop-down, with a button to create what is missing without leaving the form
const picker = (label, select, options, newLabel, panel) => {
  const q = h('input', { type: 'search', placeholder: 'Type to search', autocomplete: 'off', ariaLabel: 'Search ' + label }), slot = h('div', {});
  const fill = keep => {
    const words = q.value.trim().toLowerCase().split(/\s+/), found = options().filter(([, t]) => words.every(w => t.toLowerCase().includes(w)));
    const old = [...select.options].find(o => o.value === keep);
    if (old && keep && !found.some(([v]) => v === keep)) found.unshift([keep, old.text]);
    select.replaceChildren(new Option(q.value && !found.length ? 'Not found: add it below' : '— choose ' + label.toLowerCase() + ' —', ''), ...found.map(([v, t]) => new Option(t, v)));
    select.value = keep || '';
    return found;
  };
  const choose = v => { q.value = ''; fill(v); select.dispatchEvent(new select.ownerDocument.defaultView.Event('change')); };
  q.oninput = e => { e.stopPropagation(); fill(select.value); };
  q.onkeydown = e => { if (e.key !== 'Enter') return; e.preventDefault(); const first = fill('')[0]; if (first) choose(first[0]); };
  const add = h('button', { type: 'button', className: 'chip', onclick: () => slot.replaceChildren(panel(q.value.trim(), v => { slot.replaceChildren(); if (v) choose(v); })) }, newLabel);
  select.style.width = '100%';
  return h('div', {}, h('label', {}, label, q), select, add, slot);
};
function quickPanel(title, fields, save, done) {
  const msg = h('span', { className: 'msg', role: 'status' });
  const go = h('button', { type: 'button', className: 'main', onclick: async () => {
    go.disabled = true; msg.textContent = 'Saving…';
    try { done(await save()); } catch (e) { msg.textContent = e.message; go.disabled = false; }
  } }, 'Save and use');
  const box = h('div', { className: 'card' }, h('b', {}, title), h('div', { className: 'grid' }, fields), h('div', { className: 'bar' }, go, h('button', { type: 'button', onclick: () => done() }, 'Cancel'), msg));
  // Enter here saves the new record, not the bill underneath
  box.onkeydown = e => { if (e.key === 'Enter' && e.target.tagName !== 'BUTTON') { e.preventDefault(); go.click(); } };
  box.oninput = e => e.stopPropagation();
  return box;
}
function newItem(typed, done) {
  if (!petty) return h('p', { className: 'msg' }, 'Sign in on the Admin page to add items.');
  const [nl, name] = field('Item name'), [dl, desc] = field('Description'), [ul, unit] = field('Base unit (or type a new one)'), [sl, size] = field('Pack size'), [pl, price] = field('Price per pack', 'number');
  const list = h('datalist', { id: 'quick-uoms' }, uomList().filter(Boolean).map(u => new Option(u)));
  unit.setAttribute('list', 'quick-uoms'); name.value = typed; size.value = 1; size.inputMode = 'decimal';
  return quickPanel('New item', [nl, dl, ul, sl, pl, list], async () => {
    const n = name.value.trim(), u = unit.value.trim();
    if (!n || !u || !(+size.value > 0)) throw new Error('Enter the item name, unit and pack size.');
    if (pItems.some(x => same(x.name, n))) throw new Error('This item already exists. Search for it, or check its status under Items.');
    let uom = uoms.find(x => same(x.name, u));
    if (uom && uom.status !== 'approved') throw new Error('This unit is not approved yet.');
    if (!uom) { uom = ok(await pc.from('uoms').insert({ name: u, status: 'approved' }).select('*'))[0]; uoms.push(uom); }
    const res = ok(await pc.from('items').insert({ units: [], name: n, description: desc.value.trim() || null, uom_id: uom.id, pack_size: +size.value, price: +price.value || 0, status: 'approved', active: true }).select('*'));
    if (!res.length) throw new Error('Not saved. Sign in on the Admin page as admin.');
    pItems.push(res[0]);
    return res[0].id;
  }, done);
}
function newAccount(typed, done) {
  const [cl, code] = field('Account code'), [nl, name] = field('Account name'), [yl, type] = field('Account type', '', accountTypes());
  name.value = typed; type.value = 'Expense';
  return quickPanel('New account', [cl, nl, yl], async () => {
    const n = name.value.trim(), c = code.value.trim(), codes = setup.account_codes || {}, info = setup.account_info || {};
    if (!n) throw new Error('Type the account name.');
    if (setup.categories.some(x => same(x, n))) throw new Error('This account already exists. Search for it, or check its status in the chart of accounts.');
    if (c && setup.categories.some(x => codes[x] === c)) throw new Error('This code is already used.');
    // the name goes into the list last, so a failed save can simply be tried again
    const changes = { account_codes: { ...codes, [n]: c }, account_info: { ...info, [n]: { type: type.value } }, categories: [...setup.categories, n] };
    for (const [key, value] of Object.entries(changes)) { await saveSetup(key, value); setup[key] = value; }
    return n;
  }, done);
}
// VAT on one bill line: type the amount excluding or including VAT and the rest is worked out
function vatLine(rate, saved, changed) {
  const f = [field('Amount excl. VAT', 'number'), field('VAT %', '', ['5', '0']), field('VAT amount', 'number'), field('Amount incl. VAT', 'number')];
  const [net, pct, tax, gross] = f.map(x => x[1]), cents = v => Math.round(v * 100) / 100, text = v => v.toFixed(2);
  [net, tax, gross].forEach(i => { i.step = 'any'; i.min = ''; });
  tax.readOnly = true;
  setValues([[pct, String(+rate)]]);
  let typed = 'net';
  const work = () => {
    const from = typed === 'net' ? net : gross, to = typed === 'net' ? gross : net;
    if (from.value === '') { to.value = tax.value = ''; return; }
    const r = +pct.value, v = +from.value, other = cents(typed === 'net' ? v + cents(v * r / 100) : v * 100 / (100 + r));
    to.value = text(other); tax.value = text(cents(Math.abs(v - other)) * Math.sign(v));
  };
  if (saved?.net != null) { net.value = saved.net; tax.value = saved.vat; gross.value = saved.gross; }
  net.oninput = () => { typed = 'net'; work(); changed(); };
  gross.oninput = () => { typed = 'gross'; work(); changed(); };
  pct.onchange = () => { work(); changed(); };
  return { fields: f.map(x => x[0]), setNet: v => { typed = 'net'; net.value = v === '' ? '' : text(v); work(); },
    get: () => ({ net: +net.value, vat_rate: +pct.value, vat: +tax.value, gross: +gross.value }) };
}
// takes a line off the form only; the item or account itself is not touched
const removeButton = (list, entry, row, changed) => h('button', { type: 'button', className: 'chip', onclick: () => { list.splice(list.indexOf(entry), 1); row.remove(); changed(); } }, 'Remove line');
// item lines, shared by purchase orders and bills; bills pass a VAT rate to get VAT on each line
function itemLines(show, rate) {
  const lines = [], rows = h('div', {});
  const clean = () => lines.filter(l => l[0].value).map(([item, desc, qty, unit, price, money]) => {
    const x = pItems.find(y => y.id === item.value);
    return { itemId: x?.id || null, item: x?.name || item.selectedOptions[0].text, description: desc.value.trim(), qty: +qty.value, unit: unit.value, factor: unitsOf(x).find(u => u.label === unit.value)?.factor || 1, price: +price.value, ...money?.get() };
  });
  const usable = pItems.filter(x => x.active && x.status === 'approved');
  const add = (l = {}) => {
    const item = h('select', {}, new Option('— choose item —', ''), usable.map(x => new Option(`${x.name} (${uomName(x.uom_id)})`, x.id)));
    if (l.item && !usable.some(x => x.id === l.itemId)) item.add(new Option(l.item, l.itemId || l.item));
    item.value = l.item ? l.itemId || l.item : '';
    const f = [field('Description'), field('Quantity', 'number'), field('Unit / packing', '', []), field('Unit price', 'number')];
    const units = () => unitsOf(pItems.find(y => y.id === item.value));
    const fillUnits = () => f[2][1].replaceChildren(...units().map(u => new Option(u.label, u.label)));
    fillUnits();
    if (l.unit) setValues([[f[2][1], l.unit]]);
    f.forEach(([, i], n) => { if (n !== 2) i.value = [l.description, l.qty, , l.price][n] ?? ''; });
    const [desc, qty, , price] = f.map(x => x[1]);
    qty.step = price.step = 'any';
    // byAmount: the line total was typed, so the unit price follows it
    let byAmount = false, money = null;
    const unitPrice = () => { price.value = +qty.value > 0 ? +(money.get().net / qty.value).toFixed(6) : ''; };
    const fromPrice = () => { byAmount = false; money?.setNet(qty.value && price.value ? Math.round(qty.value * price.value * 100) / 100 : ''); };
    if (rate !== undefined) {
      money = vatLine(l.vat_rate ?? rate, l.net != null ? l : null, () => { if (byAmount) unitPrice(); show(); });
      money.fields.forEach(x => x.querySelector('input')?.addEventListener('input', () => { byAmount = true; unitPrice(); show(); }));
      if (l.net == null && l.price) fromPrice();
    }
    desc.oninput = show;
    qty.oninput = () => { if (byAmount) unitPrice(); else fromPrice(); show(); };
    price.oninput = () => { fromPrice(); show(); };
    f[2][1].onchange = () => { const u = units().find(y => y.label === f[2][1].value); if (u) f[3][1].value = u.price || ''; fromPrice(); show(); };
    item.onchange = () => { const x = usable.find(y => y.id === item.value); f[0][1].value = x?.description || ''; fillUnits(); f[2][1].onchange(); };
    const entry = [item, ...f.map(x => x[1]), money];
    lines.push(entry);
    const line = h('div', { className: 'grid' }, h('label', {}, 'Item', h('b', {}, item.value ? item.selectedOptions[0].text : '—')), f.map(x => x[0]), money?.fields || []);
    line.append(removeButton(lines, entry, line, () => { list(); show(); }));
    qty.addEventListener('input', () => list());
    rows.append(line); list();
    return entry;
  };
  // one search for the whole document: results stay open, and each tap adds a line
  const q = h('input', { type: 'search', placeholder: 'Type an item name, then tap to add', autocomplete: 'off', ariaLabel: 'Search items' });
  const results = h('div', { style: 'max-height:230px;overflow:auto;display:flex;flex-wrap:wrap;gap:6px;align-content:flex-start;margin-bottom:8px' }), slot = h('div', {});
  const lineOf = x => lines.find(l => l[0].value === x.id);
  const matches = () => {
    const words = q.value.trim().toLowerCase().split(/\s+/);
    return usable.filter(x => words.every(w => `${x.name} ${x.description || ''}`.toLowerCase().includes(w)));
  };
  const list = () => {
    const found = matches();
    results.replaceChildren(...(found.length ? found.map(x => {
      const l = lineOf(x);
      return h('button', { type: 'button', className: l ? 'chip on' : 'chip', onclick: () => pick(x) }, `${x.name} (${uomName(x.uom_id)})` + (l ? ` ✓ ${l[2].value}` : ''));
    }) : [h('span', { className: 'msg' }, 'Not found. Use + New item.')]));
  };
  // a second tap on the same item adds 1 to its quantity
  const pick = x => {
    const top = results.scrollTop;
    let l = lineOf(x);
    if (l) l[2].value = (+l[2].value || 0) + 1;
    else { l = add({ itemId: x.id, item: x.name }); l[0].onchange(); l[2].value = 1; }
    l[2].oninput();
    list(); results.scrollTop = top;
  };
  q.oninput = e => { e.stopPropagation(); list(); };
  q.onkeydown = e => { if (e.key !== 'Enter') return; e.preventDefault(); const [first] = matches(); if (first && q.value.trim()) { pick(first); q.select(); } };
  const create = h('button', { type: 'button', className: 'chip', onclick: () => slot.replaceChildren(newItem(q.value.trim(), id => {
    slot.replaceChildren();
    if (!id) return;
    const x = pItems.find(y => y.id === id); usable.push(x); pick(x);
  })) }, '+ New item');
  list();
  const box = h('div', {}, h('label', {}, 'Add items', q), results, create, slot, rows);
  return { box, add, clean, usable };
}
let poEdit = null;
const poStatus = p => p.cancelled ? 'Cancelled' : bills.some(b => b.po_no === p.po_no) ? 'Billed' : 'Open';
function purchase(v) {
  const p = poEdit?.supplier === v.name ? poEdit : null, co = setup.company || {};
  const [dl, day] = field('PO date', 'date'), [nl, no] = field('PO no.'), [el, due] = field('Delivery date', 'date'), [tl, to] = field('Deliver to (branch)', '', ['', ...active(setup.branches)]);
  const [ql, quote] = field('Quotation ref.'), [ml, terms] = field('Payment terms'), [vl, vat] = field('VAT %', '', ['5', '0']), [xl, notes] = field('Notes / conditions');
  setValues([[day, p?.day || today()], [no, p?.po_no || 'PO-' + String(Math.max(0, ...pos.map(x => +x.po_no.replace(/\D/g, ''))) + 1).padStart(4, '0')],
    [due, p?.delivery_date], [to, p?.branch], [quote, p?.quote_ref], [terms, p ? p.terms : v.terms_days ? v.terms_days + ' days from invoice' : 'Cash'], [vat, p ? String(+p.vat_rate) : v.not_vat ? '0' : '5'], [notes, p?.notes]]);
  const total = h('p', { className: 'big' });
  const sums = () => { const net = Math.round(sum(clean().map(l => l.qty * l.price)) * 100) / 100, tax = Math.round(net * vat.value) / 100; return { net, tax, gross: Math.round((net + tax) * 100) / 100 }; };
  const show = () => { const t = sums(); total.textContent = `Subtotal ${money(t.net)} · VAT ${money(t.tax)} · Total ${money(t.gross)}`; };
  const { box, add, clean, usable } = itemLines(() => show());
  (p?.lines || []).forEach(add); vat.onchange = show; show();
  const delivery = h('div', {});
  const body = h('div', {}, h('div', { className: 'grid' }, dl, nl, el, tl, ql, ml, vl, xl), h('h3', {}, 'Items'), usable.length ? '' : h('p', { className: 'msg' }, petty ? 'No active items. Create them under Items.' : 'Sign in on the Admin page to load items.'), box, total,
    h('h3', {}, 'From'), co.name ? [co.name, ...companyLines(co)].map(t => h('div', {}, t)) : h('p', { className: 'msg' }, 'Add your company details on Home first.'), delivery);
  const showDelivery = () => {
    const found = deliveryLines(to.value);
    delivery.replaceChildren(...(to.value ? [h('h3', {}, 'Deliver to: ' + to.value), ...(found.length ? found.map(t => h('div', {}, t)) : [h('p', { className: 'msg' }, 'No address saved for this branch. Add it on Home.')])] : []));
  };
  to.onchange = showDelivery; showDelivery();
  const f = form(body, async () => {
    const items = clean();
    if (!day.value || !no.value.trim() || !items.length || items.some(l => !(l.qty > 0) || !(l.price > 0))) throw new Error('Enter date, PO no., and a quantity and price for every item.');
    if (!co.name) throw new Error('Add your company details on Home first.');
    await write('cd_pos', { day: day.value, po_no: no.value.trim(), supplier: v.name, lines: items, vat_rate: +vat.value, amount: sums().gross, delivery_date: due.value || null, branch: to.value || null, quote_ref: quote.value || null, terms: terms.value || null, notes: notes.value || null }, p?.id);
    poEdit = null;
  });
  if (p) f.lastChild.append(h('button', { type: 'button', onclick: () => printPo(p, v) }, 'View / print'),
    h('button', { type: 'button', onclick: async e => { if (e.target.textContent !== 'Tap again to cancel') { e.target.textContent = 'Tap again to cancel'; return; }
      await write('cd_pos', { cancelled: true }, p.id); poEdit = null; await reload(); draw(); } }, 'Cancel order'));
  const own = pos.filter(x => x.supplier === v.name);
  return [f, h('h3', {}, 'Purchase orders (tap to open)'), table([['PO', x => x.po_no], ['Date', x => nice(x.day)], ['Total', x => money(x.amount), 1], ['Status', poStatus]], own,
    x => { if (poStatus(x) === 'Open') { poEdit = x; draw(); } else printPo(x, v); })];
}
// a clean black-on-white page; the browser's print dialog saves it as PDF
function printPo(p, v) {
  const co = setup.company || {}, lines = p.lines || [], net = sum(lines.map(l => l.qty * l.price));
  const line = (label, value) => value ? h('div', {}, `${label}: ${value}`) : '';
  main.replaceChildren(h('div', { className: 'bar noprint' }, h('button', { onclick: () => draw() }, 'Back'), h('button', { className: 'main', onclick: () => print() }, 'Print / save PDF')),
    h('div', { className: 'po' }, h('style', { textContent: '.po{background:#fff;color:#000;padding:24px;max-width:800px;margin:12px auto}.po table{margin:16px 0}.po th,.po td{position:static;background:#fff;color:#000;border-bottom:1px solid #999;white-space:normal}' }),
      h('h2', {}, co.name || ''), line('Address', co.address), line('Tel', co.tel), line('Phone', co.phone), line('Email', co.email), line('TRN', co.trn), h('h3', {}, `Purchase Order ${p.po_no}${p.cancelled ? ' (CANCELLED)' : ''}`), line('Date', nice(p.day)), line('Quotation ref.', p.quote_ref),
      h('p', {}, h('b', {}, 'Vendor: ' + v.name), line('Address', v.address), line('TRN', v.trn), line('Contact', [v.contact_name, v.phone].filter(Boolean).join(', '))),
      line('Deliver to', p.branch), deliveryLines(p.branch).map(t => h('div', {}, t)), line('Delivery date', p.delivery_date && nice(p.delivery_date)), line('Payment terms', p.terms),
      h('table', {}, [['#', 'Item and description', 'Qty', 'Unit', 'Unit price', 'Amount'], ...lines.map((l, n) => [n + 1, [l.item, l.description].filter(Boolean).join(' – '), l.qty, l.unit, money(l.price), money(l.qty * l.price)])].map((r, n) => h('tr', {}, r.map((c, k) => h(n ? 'td' : 'th', { className: k > 3 ? 'n' : '' }, String(c)))))),
      h('p', { style: 'text-align:right' }, line('Subtotal (AED)', money(net)), line(`VAT ${+p.vat_rate}% (AED)`, money(p.amount - net)), h('b', {}, `Total (AED): ${money(p.amount)}`)),
      line('Notes', p.notes), h('p', { style: 'margin-top:48px' }, 'Prepared by: ______________     Approved by: ______________     Vendor acceptance: ______________')));
  scrollTo(0, 0);
}
// one item list, shared with Petty Cash
const uomName = id => uoms.find(u => u.id === id)?.name || '';
// base unit, the item's existing pack, then any extra packing sizes
function unitsOf(x) {
  if (!x) return [];
  const base = uomName(x.uom_id), size = +x.pack_size || 1, each = (+x.price || 0) / size;
  const pack = (name, factor, price) => ({ label: factor === 1 && name === base ? base : `${name} (${+factor} ${base})`, factor: +factor, price: Math.round((+price || each * factor) * 100) / 100 });
  return [pack(base, 1), ...(size !== 1 ? [pack('Pack', size, x.price)] : []), ...(x.units || []).map(u => pack(u.name, u.factor, u.price))];
}
const uomList = () => ['', ...uoms.filter(u => u.status === 'approved').map(u => u.name)];
function uomLabel(u) {
  if (!u) return '';
  const base = u.base_id ? uomName(u.base_id) : '';
  return base ? `${u.name} · ${u.factor || 1} ${base}` : `${u.name} · base unit`;
}
function uomMasterScreen() {
  if (!petty) return [h('div', { className: 'card erp-notice' }, h('b', {}, 'Item and UOM masters need an Admin sign-in'), h('p', {}, 'Sign in on the Admin page to create, edit or deactivate procurement master data.'))];
  const edit = uomEdit ? uoms.find(x => x.id === uomEdit) : null;
  const activeBases = uoms.filter(x => x.status === 'approved' && !x.base_id && x.id !== edit?.id).sort((a, b) => a.name.localeCompare(b.name));
  const [nl, name] = field('Unit name', 'text'), [bl, base] = coreSelect('Converts to base unit', [['', 'Base unit (no conversion)'], ...activeBases.map(x => [x.id, x.name])]), [fl, factor] = field('Packing size / conversion factor', 'number'), [sl, state] = coreSelect('Status', [['approved', 'Active'], ['rejected', 'Inactive']]);
  factor.step = '0.001'; factor.min = '0.001';
  setValues([[name, edit?.name], [base, edit?.base_id || ''], [factor, edit?.factor || 1], [state, edit?.status === 'rejected' ? 'rejected' : 'approved']]);
  const explain = h('p', { className: 'erp-impact' });
  const refresh = () => { const b = activeBases.find(x => String(x.id) === String(base.value)); factor.disabled = !b; if (!b) factor.value = 1; explain.textContent = b ? `1 ${name.value.trim() || 'new unit'} = ${factor.value || 1} ${b.name}` : 'This is a base unit. Use packing sizes on the Item Master to assign item-specific packs.'; };
  base.onchange = refresh; name.oninput = refresh; factor.oninput = refresh; refresh();
  const f = form([h('div', { className: 'master-form-heading' }, h('div', {}, h('span', { className: 'eyebrow' }, 'UOM master'), h('h3', {}, edit ? 'Edit unit of measure' : 'Create unit of measure'), h('p', {}, 'Keep base units simple and use a conversion factor for cartons, cases, bags or other standard packs.'))), h('div', { className: 'grid master-form-grid' }, nl, bl, fl, sl), explain], async () => {
    const n = name.value.trim(), b = base.value || null, q = +factor.value || 1;
    if (!n) throw new Error('Enter a unit name.');
    if (uoms.some(x => x.id !== edit?.id && same(x.name, n) && x.status !== 'rejected')) throw new Error('A unit with this name already exists.');
    if (b && !(q > 0)) throw new Error('Enter a packing size above zero.');
    if (b && !activeBases.some(x => x.id === b)) throw new Error('Choose an active base unit.');
    const payload = { name: n, base_id: b, factor: b ? q : 1, status: state.value };
    if (edit) ok(await pc.from('uoms').update(payload).eq('id', edit.id));
    else ok(await pc.from('uoms').insert({ ...payload, created_by: null }));
    uomEdit = null;
  });
  const rows = [...uoms].sort((a, b) => a.name.localeCompare(b.name)).map(u => {
    const usage = pItems.filter(x => x.uom_id === u.id || (x.units || []).some(v => same(v.name, u.name))).length;
    const inactive = u.status === 'rejected';
    const remove = h('button', { type: 'button', onclick: async () => {
      if (usage) return alert('This UOM is assigned to an item. Deactivate it instead of deleting it so historical documents remain readable.');
      if (!confirm(`Delete ${u.name}?`)) return;
      try { const result = ok(await pc.from('uoms').delete().eq('id', u.id).select('id')); if (!result || !result.length) throw new Error('Delete is not enabled for this database role.'); await reload(); draw(); }
      catch (e) { try { ok(await pc.from('uoms').update({ status: 'rejected' }).eq('id', u.id)); await reload(); draw(); } catch (_) { alert(e.message || String(e)); } }
    } }, 'Delete');
    const action = h('div', { className: 'row-actions' }, h('button', { type: 'button', onclick: () => { uomEdit = u.id; procurementMasterMode = 'uoms'; draw(); } }, 'Edit'), inactive ? h('button', { type: 'button', onclick: () => { uomEdit = u.id; draw(); } }, 'Reactivate') : remove);
    return { ...u, conversion: uomLabel(u), usage: usage ? `${usage} item${usage === 1 ? '' : 's'}` : 'Unused', state: h('span', { className: 'status-badge ' + (inactive ? 'muted' : 'good') }, inactive ? 'Inactive' : 'Active'), action };
  });
  return [h('div', { className: 'master-card-intro' }, h('div', {}, h('span', { className: 'eyebrow' }, 'Master data'), h('h3', {}, 'Units of measure'), h('p', {}, 'Create, edit, deactivate and remove units. The packing size is the conversion to the selected base unit.')), h('span', { className: 'status-badge good' }, `${uoms.filter(x => x.status === 'approved').length} active`)), f, rows.length ? table([['Unit', r => r.name], ['Conversion', r => r.conversion], ['Items using it', r => r.usage], ['Status', r => r.state], ['', r => r.action]], rows) : h('p', { className: 'msg' }, 'No units yet. Create a base unit such as Each, Kg or Carton.')];
}
function uomBox() { return uomMasterScreen(); }
// many items at once from an Excel or CSV file
const ITEM_COLS = ['Item name', 'Description', 'Base unit', 'Pack size', 'Price per pack', 'Status'];
// rows as read from the sheet; the header row is found by name, so column order does not matter
function readItemRows(rows, items, units) {
  const key = x => String(x ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
  const top = rows.findIndex(r => r.some(c => key(c) === 'item name') && r.some(c => key(c) === 'base unit'));
  if (top < 0) throw new Error('No header row found. The sheet needs at least "Item name" and "Base unit" columns.');
  const at = ITEM_COLS.map(c => rows[top].findIndex(x => key(x) === key(c))), seen = new Set(), out = [];
  const num = (v, blank) => String(v).trim() === '' ? blank : Number(String(v).replace(/,/g, ''));
  rows.slice(top + 1).forEach((r, n) => {
    const [name, description, unit, sizeText, priceText, state] = at.map(i => i < 0 ? '' : String(r[i] ?? '').trim());
    if (![name, description, unit, sizeText, priceText].some(Boolean)) return;
    const size = num(sizeText, 1), price = num(priceText, 0), uom = units.filter(u => u.status !== 'rejected').find(u => key(u.name) === key(unit));
    let problem = '';
    if (!name || !unit) problem = 'Item name and base unit are needed';
    else if (!(size > 0)) problem = 'Pack size must be a number above 0';
    else if (!(price >= 0)) problem = 'Price must be a number';
    else if (state && !['active', 'inactive'].includes(key(state))) problem = 'Status must be Active or Inactive';
    else if (uom && uom.status !== 'approved') problem = 'This unit is not approved yet';
    else if (items.some(x => x.status !== 'rejected' && key(x.name) === key(name))) problem = 'Already in the list';
    else if (seen.has(key(name))) problem = 'Repeated in this file';
    if (!problem) seen.add(key(name));
    out.push({ row: top + n + 2, name, description, unit, size, price, active: key(state) !== 'inactive', uom, problem });
  });
  return out;
}
// the same sheet as the bank's: paste a block copied from Excel, starting at any cell
function pasteItems() {
  const [ul, unit] = field('Base unit (if cell is empty)', '', uomList());
  const body = h('tbody'), out = h('p'), cells = [];
  const addRow = () => {
    const inputs = ITEM_COLS.map((c, n) => {
      const i = h('input', { type: 'text', autocomplete: 'off', ariaLabel: c });
      i.dataset.col = n; i.dataset.row = cells.length;
      i.style.cssText = `width:${[180, 220, 90, 90, 110, 90][n]}px;min-height:34px;border-radius:0;padding:0 6px`;
      return i;
    });
    const status = h('td'); cells.push({ inputs, status });
    body.append(h('tr', {}, inputs.map(i => h('td', { style: 'padding:0' }, i)), status));
  };
  for (let n = 0; n < 5; n++) addRow();
  let lines = [], ready = [], fresh = [];
  const check = () => {
    for (const c of cells) { c.status.textContent = ''; c.status.className = ''; }
    // a header row pasted along with the data is ignored
    const used = cells.filter(c => c.inputs.some(i => i.value.trim()) && !same(c.inputs[0].value, ITEM_COLS[0]));
    lines = readItemRows([ITEM_COLS, ...used.map(c => c.inputs.map((i, n) => i.value.trim() || (n === 2 && c.inputs[0].value.trim() ? unit.value : '')))], pItems, uoms);
    for (const l of lines) {
      l.skip = l.problem === 'Already in the list' || l.problem === 'Repeated in this file';
      const s = used[l.row - 2].status;
      s.className = l.problem && !l.skip ? 'msg' : '';
      s.textContent = l.skip ? (l.problem === 'Already in the list' ? 'Already in the list. Skipped' : 'Repeated. Skipped') : l.problem || (l.uom ? 'OK' : 'OK · new unit ' + l.unit);
    }
    ready = lines.filter(l => !l.problem);
    fresh = [...new Map(ready.filter(l => !l.uom).map(l => [l.unit.toLowerCase(), l.unit])).values()];
    const bad = lines.filter(l => l.problem && !l.skip).length;
    out.textContent = lines.length ? `${ready.length} to save` + (fresh.length ? ` · New units: ${fresh.join(', ')}` : '') + (bad ? ` · ${bad} with errors (nothing is saved until fixed)` : '') : '';
  };
  body.onpaste = e => {
    const text = e.clipboardData.getData('text/plain').replace(/[\r\n]+$/, '');
    if (!/[\t\n]/.test(text)) return; // a single value pastes as usual
    e.preventDefault();
    const top = +e.target.dataset.row, left = +e.target.dataset.col;
    text.split(/\r?\n/).forEach((line, r) => {
      while (cells.length <= top + r) addRow();
      line.split('\t').forEach((v, c) => { const i = cells[top + r].inputs[left + c]; if (i) i.value = v.trim(); });
    });
    check();
  };
  body.oninput = unit.onchange = check;
  // Enter moves down as in Excel, it does not save
  body.onkeydown = e => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const r = +e.target.dataset.row + 1;
    if (r === cells.length) addRow();
    cells[r].inputs[+e.target.dataset.col].focus();
  };
  const sheet = h('div', { className: 'card scroll' }, h('table', {}, h('thead', {}, h('tr', {}, [...ITEM_COLS, 'Check'].map(c => h('th', {}, c)))), body));
  const f = form([h('p', {}, 'Click the cell where your first copied column belongs, then paste. You can paste several columns and rows, and repeat for columns that are apart in Excel. A blank pack size is 1, a blank status is Active.'),
    h('div', { className: 'grid' }, ul), sheet, h('button', { type: 'button', onclick: addRow }, '+ Add row'), out], async () => {
    check();
    if (lines.some(l => l.problem && !l.skip)) throw new Error('Fix the rows with errors.');
    if (!ready.length) throw new Error('Nothing to save.');
    for (const name of fresh) if (!uoms.some(u => u.status === 'approved' && same(u.name, name))) uoms.push(ok(await pc.from('uoms').insert({ name, status: 'approved' }).select('*'))[0]);
    // one insert: all items are saved, or none
    const res = ok(await pc.from('items').insert(ready.map(x => ({ units: [], name: x.name, description: x.description || null, uom_id: uoms.find(u => u.status === 'approved' && same(u.name, x.unit)).id, pack_size: x.size, price: x.price, status: 'approved', active: x.active }))).select('id'));
    if (!res.length) throw new Error('Not saved. Sign in on the Admin page as admin.');
  });
  f.lastChild.firstChild.textContent = 'Save all';
  return panel('paste items', 'Paste from Excel (many entries)', f);
}
function itemScreen() {
  if (!petty) return [h('div', { className: 'card erp-notice' }, h('b', {}, 'Item Master needs an Admin sign-in'), h('p', {}, 'Sign in on the Admin page to create, edit or deactivate items.'))];
  const it = itemEdit, approved = uoms.filter(x => x.status === 'approved').sort((a, b) => a.name.localeCompare(b.name));
  const linkedAccounts = (erpLedger.accounts || []).filter(x => x.active && ['expense', 'asset', 'control'].includes(x.account_type)).sort((a, b) => a.code.localeCompare(b.code));
  const accountOptions = [['', 'Choose linked ERP account'], ...linkedAccounts.map(x => [x.code, `${x.code} · ${x.name}`])];
  const [nl, name] = field('Item name'), [dl, desc] = field('Description'), [ul, unit] = coreSelect('Base unit', [['', 'Choose the item base unit'], ...approved.map(x => [x.id, x.name])]), [sl, size] = field('Pack size', 'number'), [pl, price] = field('Price per pack', 'number'), [acl, linkedAccount] = coreSelect('Linked ERP account', accountOptions), [al, state] = coreSelect('Status', [['true', 'Active'], ['false', 'Inactive']]);
  size.step = '0.001'; size.min = '0.001'; price.min = '0'; price.step = '0.01';
  setValues([[name, it?.name], [desc, it?.description], [unit, it?.uom_id || ''], [size, it?.pack_size || 1], [price, it?.price || ''], [linkedAccount, it?.posting_account_code || ''], [state, String(it?.active !== false)]]);
  const packs = [], box = h('div', { className: 'packing-size-list' });
  const addPack = (p = {}) => {
    const [pl, pack] = coreSelect('Packing UOM', [['', 'Choose a packing UOM'], ...approved.map(x => [x.id, x.name])]), [fl, factor] = field('Holds base units', 'number'), [prl, packPrice] = field('Price for this pack', 'number');
    factor.step = '0.001'; factor.min = '0.001'; packPrice.step = '0.01'; packPrice.min = '0';
    const selected = approved.find(x => x.id === p.uom_id || same(x.name, p.name));
    setValues([[pack, selected?.id || ''], [factor, p.factor || selected?.factor || ''], [packPrice, p.price || '']]);
    const row = h('div', { className: 'packing-size-row' }, h('div', { className: 'packing-size-row-head' }, h('strong', {}, 'Alternate pack'), h('button', { type: 'button', className: 'chip', onclick: () => { packs.splice(packs.indexOf(record), 1); row.remove(); } }, 'Remove')), h('div', { className: 'grid' }, pl, fl, prl));
    const record = { pack, factor, packPrice, row }; packs.push(record); box.append(row);
    pack.onchange = () => { const selectedUom = approved.find(x => x.id === pack.value); if (selectedUom && !factor.value) factor.value = selectedUom.factor || ''; };
  };
  (it?.units || []).forEach(addPack);
  const formBody = h('div', {}, h('div', { className: 'master-form-heading' }, h('div', {}, h('span', { className: 'eyebrow' }, 'Item master'), h('h3', {}, it ? 'Edit item' : 'Create item'), h('p', {}, 'Assign the base UOM, pack size, price and ERP posting account. Add alternate packing UOMs when the same item is bought in cartons, cases or other packs.'))), h('div', { className: 'grid master-form-grid' }, nl, dl, ul, sl, pl, acl, al), h('div', { className: 'packing-heading' }, h('div', {}, h('h4', {}, 'Packing sizes and UOM assignments'), h('p', { className: 'msg' }, 'The base UOM is used for the default price. Each alternate row is a conversion and its own price.')), h('button', { type: 'button', onclick: () => addPack() }, '+ Add packing UOM')), box);
  const f = form(formBody, async () => {
    const n = name.value.trim(), u = approved.find(x => x.id === unit.value), units = packs.map(x => { const chosen = approved.find(y => y.id === x.pack.value); return { name: chosen?.name || '', uom_id: chosen?.id || null, factor: +x.factor.value, price: +x.packPrice.value || 0 }; }).filter(x => x.name);
    if (!n || !u || !(+size.value > 0)) throw new Error('Enter the item name, choose a base UOM and enter a pack size above zero.');
    if (pItems.some(x => x.id !== it?.id && x.status === 'approved' && same(x.name, n))) throw new Error('An active item with this name already exists.');
    if (packs.some(x => !x.pack.value || !(+x.factor.value > 0))) throw new Error('Choose a packing UOM and enter its conversion factor on every row.');
    const rec = { units, name: n, description: desc.value.trim() || null, uom_id: u.id, pack_size: +size.value, price: +price.value || 0, posting_account_code: linkedAccount.value || null, status: 'approved', active: state.value === 'true' };
    const res = ok(await (it ? pc.from('items').update(rec).eq('id', it.id) : pc.from('items').insert(rec)).select('id'));
    if (!res.length) throw new Error('Not saved. Sign in on the Admin page as admin.');
    itemEdit = null;
  });
  const activeCount = pItems.filter(x => x.status === 'approved' && x.active !== false).length, inactiveCount = pItems.filter(x => x.status === 'approved' && x.active === false).length;
  const rows = pItems.filter(x => x.status === 'approved').sort((a, b) => a.name.localeCompare(b.name)).map(x => ({ ...x, base: uomName(x.uom_id) || '—', account: x.posting_account_code || 'Not linked', packs: unitsOf(x).map(y => y.label).join(' · '), state: h('span', { className: 'status-badge ' + (x.active !== false ? 'good' : 'muted') }, x.active !== false ? 'Active' : 'Inactive'), action: h('div', { className: 'row-actions' }, h('button', { type: 'button', onclick: () => { itemEdit = x; procurementMasterMode = 'items'; draw(); scrollTo(0, 0); } }, 'Edit'), h('button', { type: 'button', onclick: async () => { try { ok(await pc.from('items').update({ active: x.active === false }).eq('id', x.id)); await reload(); draw(); } catch (e) { alert(e.message || String(e)); } } }, x.active !== false ? 'Deactivate' : 'Reactivate')) }));
  return [h('div', { className: 'master-card-intro' }, h('div', {}, h('span', { className: 'eyebrow' }, 'Master data'), h('h3', {}, 'Items'), h('p', {}, 'Create and edit items, assign base and alternate UOMs, link each item to its ERP posting account, and deactivate items without deleting history.')), h('div', { className: 'master-counts' }, h('span', { className: 'status-badge good' }, `${activeCount} active`), h('span', { className: 'status-badge muted' }, `${inactiveCount} inactive`))), f, !it ? pasteItems() : '', rows.length ? table([['Item', r => r.name], ['Base UOM', r => r.base], ['ERP account', r => r.account], ['Packing sizes', r => r.packs], ['Pack price', r => money(r.price), 1], ['Status', r => r.state], ['', r => r.action]], rows) : h('p', { className: 'msg' }, 'No items yet. Create the first item above.')];
}
// every order, newest first (only the open vendor's on a vendor page)
function poList() {
  const rows = pos.filter(p => !openVendor || p.supplier === openVendor).sort((a, b) => b.day.localeCompare(a.day) || b.po_no.localeCompare(a.po_no));
  const vendor = p => suppliers.find(s => s.name === p.supplier) || { name: p.supplier };
  const btn = (text, go) => h('button', { type: 'button', className: 'chip', onclick: go }, text);
  return [h('h3', {}, rows.length ? 'Purchase orders' : 'No purchase orders yet'),
    table([['PO', p => p.po_no], ['Date', p => nice(p.day)], ['Vendor', p => p.supplier], ['Total', p => money(p.amount), 1], ['Status', poStatus],
      ['Actions', p => [btn('View', () => printPo(p, vendor(p))),
        poStatus(p) === 'Open' ? btn('Edit', () => { poEdit = p; openVendor = p.supplier; mode = 'Create Purchase'; draw(); scrollTo(0, 0); }) : '',
        btn('Print', () => { printPo(p, vendor(p)); print(); })]]], rows)];
}
// the actions at the top of Vendors
function actions() {
  if (mode !== 'Create Purchase') poEdit = null;
  const bar = h('div', { className: 'bar card' }, ['Create Purchase', 'Record Bill', 'Record Credit Note', 'Record Payments', 'Purchase Orders', 'Items'].map(n =>
    h('button', { type: 'button', className: n === mode ? 'on' : '', onclick: () => { mode = mode === n ? '' : n; billType = ''; itemEdit = null; draw(); } }, n)));
  if (!mode) return [bar];
  if (mode === 'Items') return [bar, ...itemScreen()];
  if (mode === 'Purchase Orders') return [bar, ...poList()];
  const [vl, pick] = field('Vendor', '', ['', ...suppliers.map(s => s.name).sort()]);
  pick.value = openVendor;
  pick.onchange = () => { openVendor = pick.value; draw(); };
  const v = suppliers.find(s => s.name === openVendor), head = [bar, h('div', { className: 'card' }, vl)];
  if (mode === 'Record Bill') {
    head.push(h('div', { className: 'bar' }, ['With Purchase Order', 'Without Purchase Order'].map(n =>
      h('button', { type: 'button', className: n === billType ? 'on' : '', onclick: () => { billType = n; draw(); } }, n))));
    if (!billType) return head;
  }
  if (!v) return [...head, h('p', {}, 'Choose a vendor. A vendor marked "Not saved here" must be saved first.')];
  const [dl, day] = field('Date', 'date'), [al, amount] = field('Amount', 'number'), [nl, notes] = field('Description');
  day.value = today();
  if (mode === 'Create Purchase') return [...head, ...purchase(v)];
  if (mode === 'Record Bill') {
    if (billType === 'Without Purchase Order') return [...head, ...vendorBills(v, null).slice(0, 2)];
    const open = pos.filter(p => p.supplier === v.name && !p.cancelled && !bills.some(b => b.po_no === p.po_no));
    return [...head, h('h3', {}, open.length ? 'Tap the purchase order being billed' : 'No open purchase orders'),
      table([['PO', p => p.po_no], ['Date', p => nice(p.day)], ['Amount', p => money(p.amount), 1], ['Description', p => p.notes]], open,
        p => main.querySelector('#pobill').replaceChildren(...vendorBills(v, null, p).slice(0, 2))), h('div', { id: 'pobill' })];
  }
  const due = bills.filter(b => b.supplier === v.name && owing(b) > 0);
  if (mode === 'Record Credit Note') {
    const [il, no] = field('Credit note no.'), [bl, bill] = field('Against bill', '', ['', ...due.map(b => b.invoice_no)]);
    return [...head, form(h('div', { className: 'grid' }, dl, il, bl, al, nl), async () => {
      const b = due.find(x => x.invoice_no === bill.value);
      if (!day.value || !no.value.trim() || !b || !(+amount.value > 0)) throw new Error('Enter date, credit note no., bill and amount.');
      if (+amount.value > owing(b) + 0.005) throw new Error('The credit is more than the ' + money(owing(b)) + ' still owing on this bill.');
      await write('cd_bills', { day: day.value, invoice_no: no.value.trim(), supplier: v.name, amount: -amount.value, branch: b.branch, notes: notes.value || null, credit_of: b.invoice_no });
      mode = '';
    })];
  }
  const rows = due.map(b => ({ b, box: h('input', { type: 'checkbox' }) }));
  const pay = h('button', { type: 'button', className: 'main', onclick: () => {
    const chosen = rows.filter(x => x.box.checked).map(x => x.b);
    tab = 'Bank'; mode = '';
    draw({ day: today(), account: setup.accounts[0].name, type: 'Supplier payment', category: v.category, payee: v.name, ref: chosen.map(b => b.invoice_no).join(', '), money_out: Math.round(sum(chosen.map(owing)) * 100) / 100 || '' });
  } }, 'Continue to payment');
  return [...head, h('div', { className: 'card' }, rows.length ? rows.map(x => h('label', { className: 'pick' }, x.box, `${x.b.invoice_no} · due ${nice(dueDate(x.b))} · ${money(owing(x.b))}`)) : h('p', {}, 'No unpaid bills. Continue to record an advance.'), pay)];
}
function vendorBills(vendor, row, po) {
    const [dl, day] = field('Invoice date', 'date'), [il, inv] = field('Invoice no.');
    const [al, amount] = field('Total amount', 'number'), [ul, due] = field('Due date', 'date'), [bl, branch] = field('Branch', '', ['', ...active(setup.sites)]), [nl, notes] = field('Notes');
    if (row) setValues([[day, row.day], [inv, row.invoice_no], [amount, row.gross], [due, row.due], [branch, row.branch], [notes, row.notes]]);
    else day.value = today();
    day.onchange = () => { if (day.value) due.value = new Date(Date.parse(day.value) + vendor.terms_days * 864e5).toISOString().slice(0, 10); };
    if (!row) day.onchange();
    if (po) setValues([[branch, po.branch], [notes, po.notes]]);
    // two tabs on one bill: stock items, and amounts posted straight to accounts
    const src = row || po || {}, rate = +(src.vat_rate ?? (vendor.not_vat ? 0 : 5)), accounts = [], accountBox = h('div', {});
    const cents = v => Math.round(v * 100) / 100;
    const accountClean = () => accounts.map(([a, memo, money]) => { const m = money.get(); return { account: a.value, memo: memo.value.trim(), amount: m.net, vat_rate: m.vat_rate, vat: m.vat, gross: m.gross }; }).filter(l => l.account || l.amount);
    const totals = () => {
      const list = items.clean(), direct = accountClean(), add = (l, k) => cents(sum(l.map(x => x[k] || 0)));
      return { item: add(list, 'gross'), direct: add(direct, 'gross'), net: cents(add(list, 'net') + add(direct, 'amount')), vat: cents(add(list, 'vat') + add(direct, 'vat')), all: cents(add(list, 'gross') + add(direct, 'gross')) };
    };
    const summary = h('p', { className: 'big' });
    const show = () => {
      const t = totals(), used = items.clean().length || accountClean().length;
      amount.readOnly = !!used;
      if (used) amount.value = t.all;
      else if (amount.dataset.lines) amount.value = '';
      amount.dataset.lines = used ? '1' : '';
      summary.textContent = used ? `Items ${money(t.item)} + Accounts ${money(t.direct)} = Total ${money(t.all)} (excl. VAT ${money(t.net)} · VAT ${money(t.vat)})` : '';
    };
    const items = itemLines(() => show(), rate);
    const addAccount = (l = {}) => {
      const f = [accountField('Account'), field('Memo')];
      if (l.account && ![...f[0][1].options].some(o => o.value === l.account)) f[0][1].add(new Option(accountName(l.account), l.account));
      setValues([[f[0][1], l.account], [f[1][1], l.memo]]);
      f.forEach(([, i]) => { i.oninput = i.onchange = show; });
      // lines saved before this change hold only the net amount and rate
      const r = l.vat_rate ?? rate, tax = l.vat ?? Math.round((l.amount || 0) * r) / 100;
      const money = vatLine(r, l.amount != null ? { net: l.amount, vat: tax, gross: l.gross ?? Math.round((l.amount + tax) * 100) / 100 } : null, show);
      const list = () => setup.categories.filter(c => !(setup.inactive_accounts || []).includes(c)).map(c => [c, accountName(c)]).sort((a, b) => a[1].localeCompare(b[1]));
      const account = picker('Account', f[0][1], list, '+ New account', newAccount);
      const entry = [f[0][1], f[1][1], money], line = h('div', { className: 'grid' }, account, f[1][0], money.fields);
      line.append(removeButton(accounts, entry, line, show));
      accounts.push(entry); accountBox.append(line);
    };
    (src.lines || []).forEach(items.add);
    (row?.account_lines?.length ? row.account_lines : [{}]).forEach(addAccount);
    const itemTab = h('div', {}, items.usable.length ? '' : h('p', { className: 'msg' }, petty ? 'No active items. Create them under Items.' : 'Sign in on the Admin page to load items.'), items.box);
    const accountTab = h('div', {}, accountBox, h('button', { type: 'button', onclick: () => addAccount() }, '+ Add account line'));
    const tabs = [['Items', itemTab], ['Accounts', accountTab]].map(([name, body]) => [h('button', { type: 'button' }, name), body]);
    const open = n => tabs.forEach(([b, body], m) => { b.className = m === n ? 'on' : ''; body.style.display = m === n ? '' : 'none'; });
    tabs.forEach(([b], n) => { b.onclick = () => open(n); });
    open(0);
    // an older bill with only a total keeps it until lines are typed
    if (po && !po.lines?.length) amount.value = po.amount;
    show();
    const f = form(h('div', {}, h('div', { className: 'grid' }, dl, il, ul, bl, nl), h('div', { className: 'bar' }, tabs.map(t => t[0])), tabs.map(t => t[1]), summary, h('div', { className: 'grid' }, al)), async () => {
      const lines = items.clean(), account_lines = accountClean();
      if (lines.some(l => !(l.qty > 0) || !(l.price > 0))) throw new Error('Enter a quantity and a price or amount for every item.');
      if (account_lines.some(l => !l.account || !l.amount)) throw new Error('Choose an account and enter an amount on every account line.');
      // lines are only sent when used, so plain bills save as before
      const extra = lines.length || account_lines.length || row?.lines?.length || row?.account_lines?.length ? { lines, account_lines, vat_rate: rate } : {};
      if (!day.value || !inv.value.trim() || !(+amount.value)) throw new Error('Enter date, invoice no. and amount.');
      if ([...bills, ...credits].some(b => b.invoice_no === inv.value.trim() && b.id !== row?.id)) throw new Error('This invoice number is already entered.');
      await write('cd_bills', { ...extra, po_no: po?.po_no || row?.po_no || null, day: day.value, invoice_no: inv.value.trim(), supplier: vendor.name, amount: +amount.value, due: due.value || null, branch: branch.value || null, notes: notes.value || null }, row?.id);
      mode = '';
    }, row && (async () => { await voidLegacyEntry('cd_bills', row.id); } ), 'Void');
    if (row && owing(row) > 0) f.lastChild.append(h('button', { type: 'button', onclick: () => { tab = 'Bank'; draw({ day: today(), account: setup.accounts[0].name, type: 'Supplier payment',
      category: suppliers.find(s => s.name === row.supplier)?.category, site: row.branch, payee: row.supplier, ref: row.invoice_no, money_out: owing(row) }); } }, 'Pay ' + money(owing(row))));
    const list = bills.filter(x => x.supplier === vendor.name).sort((a, b) => (owing(a) <= 0) - (owing(b) <= 0) || dueDate(a).localeCompare(dueDate(b)));
     return [h('h3', {}, row ? 'Edit bill' : 'Bills'), ...(row || mode ? [f] : []), table([['Invoice', r => r.invoice_no], ['Due', r => nice(dueDate(r))], ['Amount', r => money(r.amount), 1], ['Owing', r => money(owing(r)), 1], ['Status', billStatus]], list, draw)];
}
function vendorErpHistory(vendor) {
  if (!vendor?.id) return [h('p', { className: 'msg' }, 'Save this vendor first to connect ERP purchase orders, bills and payment history.')];
  const id = String(vendor.id), orders = (erpProcurement.orders || []).filter(x => String(x.vendor_id) === id), bills_ = (erpProcurement.bills || []).filter(x => String(x.vendor_id) === id), statuses = new Map((erpProcurement.paymentStatus || []).map(x => [x.vendor_bill_id, x])), matches = new Map((erpProcurement.billMatches || []).map(x => [x.vendor_bill_id, x]));
  const goProcurement = label => h('button', { type: 'button', onclick: () => { tab = 'Procurement'; procVendorId = id; mode = ''; draw(); } }, label);
  const openVendorMaster = () => { tab = 'Vendors'; openVendor = vendor.name; mode = ''; draw(vendor); };
  const openLegacyBill = row => { tab = 'Vendors'; openVendor = vendor.name; mode = ''; draw(row); };
  const openLegacyPayment = row => { tab = row?.cheque_no ? 'Cheques' : 'Bank'; mode = ''; draw(row); };
  const openPaymentEdit = row => { paymentEdit = row; procVendorId = id; tab = 'Procurement'; mode = ''; draw(); };
  const editErpBill = bill => { if (!['submitted', 'approved'].includes(bill.status)) return alert('Posted, cancelled and void ERP bills cannot be edited. Use the credit-note or void workflow.'); procurementOrderEdit = null; procurementBillEdit = bill; procVendorId = id; procureMode = 'bill'; tab = 'Procurement'; mode = ''; draw(); };
  const postBill = b => h('button', { type: 'button', onclick: async e => { e.stopPropagation(); if (!confirm(`Post ${b.invoice_no} to Accounts Payable?`)) return; try { ok(await sb.schema('acct').rpc('post_vendor_bill', { p_bill_id: b.id })); await Promise.all([loadProcurement(), loadJournal()]); draw(); } catch (e2) { alert(e2.message || String(e2)); } } }, 'Post');
  const editErpOrder = order => {
    if (order.request_id || order.status !== 'approved') return alert('Only approved direct purchase orders without an approval request can be edited.');
    if ((erpProcurement.receipts || []).some(r => String(r.purchase_order_id) === String(order.id) && r.status !== 'cancelled')) return alert('This purchase order has receiving evidence and cannot be edited.');
    if (bills_.some(b => String(b.purchase_order_id) === String(order.id) && !['rejected', 'cancelled', 'void'].includes(b.status))) return alert('This purchase order has an active vendor bill and cannot be edited.');
    procurementOrderEdit = order; procurementBillEdit = null; procVendorId = id; procureMode = 'po'; tab = 'Procurement'; mode = ''; draw();
  };
  const poRows = orders.map(o => ({ ...o, branch: branchName(o.branch_id), state: h('span', { className: 'status-badge ' + (o.status === 'approved' ? 'good' : o.status === 'rejected' || o.status === 'cancelled' ? 'muted' : 'warn') }, o.status), action: h('div', { className: 'row-actions' }, !o.request_id && o.status === 'approved' ? h('button', { type: 'button', onclick: e => { e.stopPropagation(); editErpOrder(o); } }, 'Edit') : '', goProcurement('Open PO workflow')) }));
  const billRows = bills_.map(b => { const s = statuses.get(b.id), m = matches.get(b.id); return { ...b, branch: branchName(b.branch_id), outstanding: s ? +s.outstanding_amount : +b.total_amount, match: m?.match_state || 'Not matched', state: h('span', { className: 'status-badge ' + (b.status === 'posted' ? 'good' : b.status === 'rejected' || b.status === 'cancelled' || b.status === 'void' ? 'muted' : 'warn') }, b.status), action: h('div', { className: 'row-actions' }, ['submitted', 'approved'].includes(b.status) ? h('button', { type: 'button', onclick: e => { e.stopPropagation(); editErpBill(b); } }, 'Edit') : '', b.status === 'approved' ? postBill(b) : '', goProcurement('Open')) }; });
  const paymentRows = (erpProcurement.payments || []).filter(p => bills_.some(b => b.id === p.vendor_bill_id)).map(p => {
    const bankRow = (bank || []).find(x => String(x.id) === String(p.bank_id)), chequeRow = (cheques || []).find(x => String(x.id) === String(p.cheque_id));
    return { ...p, invoice: bills_.find(b => b.id === p.vendor_bill_id)?.invoice_no || p.vendor_bill_id, source: bankRow ? `Bank · ${bankRow.ref || bankRow.account || bankRow.id}` : chequeRow ? `Cheque · ${chequeRow.cheque_no || chequeRow.id}` : 'Payment source', state: h('span', { className: 'status-badge ' + (p.status === 'allocated' ? 'good' : 'muted') }, p.status), action: h('div', { className: 'row-actions' }, p.status === 'allocated' ? h('button', { type: 'button', onclick: e => { e.stopPropagation(); openPaymentEdit(p); } }, 'Edit') : '', bankRow || chequeRow ? h('button', { type: 'button', onclick: e => { e.stopPropagation(); openLegacyPayment(bankRow || chequeRow); } }, 'Open source') : '') };
  });
  const creditRows = (credits || []).filter(c => c.supplier === vendor.name);
  const legacyBills = (bills || []).filter(b => b.supplier === vendor.name), legacyPayments = paymentsTo(vendor.name);
  const activityRows = [
    ...orders.map(o => ({ day: o.ordered_on, type: 'Purchase order', ref: o.po_no, branch: branchName(o.branch_id), debit: +o.total_amount || 0, credit: 0, state: o.status, open: () => { tab = 'Procurement'; procVendorId = id; draw(); } })),
    ...bills_.map(b => ({ day: b.invoice_date, type: 'ERP bill', ref: b.invoice_no, branch: branchName(b.branch_id), debit: +b.total_amount || 0, credit: 0, state: b.status, open: () => editErpBill(b) })),
    ...paymentRows.map(p => ({ day: p.paid_on, type: 'ERP payment', ref: p.invoice, branch: '—', debit: 0, credit: Math.abs(+p.amount || 0), state: p.status, open: p.status === 'allocated' ? () => openPaymentEdit(p) : null })),
    ...legacyBills.map(b => ({ day: b.day, type: 'Historical bill', ref: b.invoice_no, branch: b.branch || '—', debit: +b.gross || +b.amount || 0, credit: 0, state: billStatus(b), open: () => openLegacyBill(b) })),
    ...creditRows.map(c => ({ day: c.day, type: 'Credit note', ref: c.invoice_no, branch: c.branch || '—', debit: 0, credit: Math.abs(+c.amount || 0), state: 'Recorded', open: () => openLegacyBill(c) })),
    ...legacyPayments.map(p => ({ day: p.day, type: 'Historical payment', ref: p.ref || p.cheque_no || '—', branch: p.site || '—', debit: 0, credit: Math.abs(+p.money_out || 0), state: 'Recorded', open: () => openLegacyPayment(p) }))
  ].filter(x => x.day).sort((a, b) => a.day.localeCompare(b.day) || a.type.localeCompare(b.type));
  let running = 0;
  activityRows.forEach(x => { running += (+x.debit || 0) - (+x.credit || 0); x.balance = running; });
  const ledgerRows = [...activityRows].reverse();
  const ledgerCols = [['Date', r => nice(r.day)], ['Type', r => r.type], ['Reference', r => r.ref], ['Branch', r => r.branch], ['Debit', r => money(r.debit), 1], ['Credit', r => money(r.credit), 1], ['Running balance', r => money(r.balance), 1], ['Status', r => r.state]];
  const recordCredit = h('button', { type: 'button', onclick: () => { mode = 'Record Credit Note'; draw(); } }, 'Record credit note');
  const profile = h('div', { className: 'card vendor-workspace-profile' }, h('div', {}, h('span', { className: 'eyebrow' }, 'Vendor master'), h('h3', {}, vendor.name), h('p', { className: 'msg' }, [vendor.contact_name, vendor.phone, vendor.trn ? `TRN ${vendor.trn}` : 'TRN not registered'].filter(Boolean).join(' · '))), h('div', { className: 'bar' }, h('button', { type: 'button', onclick: openVendorMaster }, 'Edit vendor details'), goProcurement('Open procurement')));
  return [profile,
    h('details', { className: 'card vendor-panel', open: true }, h('summary', {}, `Vendor ledger · ${ledgerRows.length}`), ledgerRows.length ? smartTable({ title: `${vendor.name} vendor ledger`, file: `wofl-vendor-ledger-${vendor.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`, cols: ledgerCols, rows: ledgerRows, pick: r => r.open?.(), className: 'vendor-ledger' }) : h('p', { className: 'msg' }, 'No activity has been recorded for this vendor yet.')),
    h('details', { className: 'card vendor-panel' }, h('summary', {}, `ERP purchase orders · ${poRows.length}`), poRows.length ? table([['PO', r => r.po_no], ['Ordered', r => nice(r.ordered_on)], ['Branch', r => r.branch], ['Total', r => money(r.total_amount), 1], ['Status', r => r.state], ['', r => r.action]], poRows) : h('p', { className: 'msg' }, 'No ERP purchase orders for this vendor yet.'), goProcurement('Open purchase order workflow')),
    h('details', { className: 'card vendor-panel', open: true }, h('summary', {}, `ERP bills & posting · ${billRows.length}`), billRows.length ? table([['Invoice', r => r.invoice_no], ['Invoice date', r => nice(r.invoice_date)], ['Due', r => r.due_date ? nice(r.due_date) : '—'], ['Branch', r => r.branch], ['Total', r => money(r.total_amount), 1], ['Outstanding', r => money(r.outstanding), 1], ['Match', r => r.match], ['Status', r => r.state], ['', r => r.action]], billRows) : h('p', { className: 'msg' }, 'No ERP vendor bills for this vendor yet.'), goProcurement('Open bill and receipt controls')),
    h('details', { className: 'card vendor-panel' }, h('summary', {}, `ERP payments · ${paymentRows.length}`), paymentRows.length ? table([['Invoice', r => r.invoice], ['Paid on', r => nice(r.paid_on)], ['Source', r => r.source], ['Amount', r => money(r.amount), 1], ['Status', r => r.state], ['', r => r.action]], paymentRows) : h('p', { className: 'msg' }, 'No ERP payment allocations for this vendor yet.'), goProcurement('Open payment allocation')),
    h('details', { className: 'card vendor-panel' }, h('summary', {}, `Credit notes · ${creditRows.length}`), creditRows.length ? table([['Credit note', r => r.invoice_no], ['Date', r => nice(r.day)], ['Against bill', r => r.credit_of], ['Amount', r => money(Math.abs(r.amount)), 1], ['Notes', r => r.notes || '—']], creditRows) : h('p', { className: 'msg' }, 'No credit notes recorded for this vendor yet.'), recordCredit)];
}

const pettyHolderName = uid => pettyProfiles.find(p => p.user_id === uid)?.email || 'Petty cash account';
function pettyCashControlScreen() {
  const heading = h('div', { className: 'section-heading' }, h('div', {}, h('span', { className: 'eyebrow' }, 'Petty Cash control'), h('h2', {}, 'Top-ups and cash counts'), h('p', {}, 'Request, approve and pay petty cash top-ups, then record physical cash counts with an independent sign-off.')));
  if (!pettyUserId) return [heading, h('div', { className: 'card erp-notice' }, h('b', {}, 'Petty Cash sign-in required'), h('p', {}, 'Sign in through the Petty Cash/Admin session, then reload Finance Desk.'))];
  if (pettyControlError) return [heading, h('div', { className: 'card erp-notice' }, h('b', {}, 'Petty Cash controls are not connected'), h('p', {}, pettyControlError), h('p', { className: 'msg' }, 'Apply supabase/phase30.sql to the Petty Cash project.'))];
  const people = pettyProfiles.filter(p => p.approved !== false);
  if (!people.length) return [heading, h('div', { className: 'card erp-notice' }, h('b', {}, 'No approved petty-cash holders found'), h('p', {}, 'Approve staff profiles in Petty Cash before creating a top-up or cash count.'))];
  const personOptions = people.map(p => [p.user_id, p.email || p.user_id]);
  const makeHolder = label => { const [el, select] = coreSelect(label, personOptions); return [el, select]; };
  const [th, topupHolder] = makeHolder('Cash holder');
  const [tb, topupBranch] = field('Branch', '', ['', ...(setup.branches || [])]);
  const [ta, topupAmount] = field('Amount', 'number'), [tn, topupNotes] = field('Reason / notes');
  const topupForm = form(h('div', {}, h('h3', {}, 'Request a top-up'), h('p', { className: 'msg' }, 'A second administrator must approve it before payment. The payment creates one received transaction for the selected holder.'), h('div', { className: 'grid' }, th, tb, ta, tn)), async () => {
    if (!topupHolder.value || !(+topupAmount.value > 0)) throw new Error('Choose a holder and enter a positive amount.');
    ok(await pc.rpc('request_cash_topup', { p_holder_user_id: topupHolder.value, p_amount: +topupAmount.value, p_branch: topupBranch.value || null, p_notes: topupNotes.value.trim() }));
    topupAmount.value = ''; topupNotes.value = '';
  });
  const topupAction = r => {
    if (r.status === 'pending' && r.requested_by !== pettyUserId) return h('div', { className: 'row-actions' },
      h('button', { type: 'button', onclick: async () => { const note = prompt('Approval note (optional):') || ''; try { ok(await pc.rpc('decide_cash_topup', { p_request_id: r.id, p_decision: 'approved', p_note: note })); await reload(); draw(); } catch (e) { alert(e.message || String(e)); } } }, 'Approve'),
      h('button', { type: 'button', onclick: async () => { const note = prompt('Reason for rejection:'); if (!note?.trim()) return; try { ok(await pc.rpc('decide_cash_topup', { p_request_id: r.id, p_decision: 'rejected', p_note: note.trim() })); await reload(); draw(); } catch (e) { alert(e.message || String(e)); } } }, 'Reject'));
    if (r.status === 'approved') return h('button', { type: 'button', onclick: async () => { if (!confirm(`Pay ${money(r.amount)} to ${pettyHolderName(r.holder_user_id)}?`)) return; try { ok(await pc.rpc('pay_cash_topup', { p_request_id: r.id, p_txn_date: today() })); await reload(); draw(); } catch (e) { alert(e.message || String(e)); } } }, 'Pay');
    return '';
  };
  const topupRows = pettyTopups.map(r => ({ ...r, holder: pettyHolderName(r.holder_user_id), maker: pettyHolderName(r.requested_by), state: h('span', { className: 'status-badge ' + (r.status === 'paid' ? 'good' : r.status === 'rejected' || r.status === 'cancelled' ? 'muted' : 'warn') }, r.status), action: topupAction(r) }));
  const [ch, countHolder] = makeHolder('Cash holder');
  const [ca, countedAmount] = field('Physical cash counted', 'number'), [cd, countDate] = field('Count date', 'date'), [cn, countNotes] = field('Count notes');
  countDate.value = today();
  const expected = h('p', { className: 'erp-impact' });
  const expectedFor = () => { const person = pettyCashPeople().find(x => x.uid === countHolder.value); expected.textContent = `Expected from Petty Cash ledger: AED ${money(person?.balance || 0)} · Difference is calculated and stored server-side.`; };
  countHolder.onchange = expectedFor; expectedFor();
  const countForm = form(h('div', {}, h('h3', {}, 'Record a cash count'), h('p', { className: 'msg' }, 'The count is pending until another administrator signs it off.'), h('div', { className: 'grid' }, ch, cd, ca, cn), expected), async () => {
    if (!countHolder.value || !(+countedAmount.value >= 0)) throw new Error('Choose a holder and enter the physical cash counted.');
    ok(await pc.rpc('record_cash_count', { p_holder_user_id: countHolder.value, p_counted_amount: +countedAmount.value, p_counted_on: countDate.value || today(), p_notes: countNotes.value.trim() }));
    countedAmount.value = ''; countNotes.value = '';
  });
  const countAction = r => r.status === 'pending' && r.recorded_by !== pettyUserId ? h('div', { className: 'row-actions' },
    h('button', { type: 'button', onclick: async () => { const note = prompt('Sign-off note (optional):') || ''; try { ok(await pc.rpc('sign_off_cash_count', { p_count_id: r.id, p_accept: true, p_note: note })); await reload(); draw(); } catch (e) { alert(e.message || String(e)); } } }, 'Sign off'),
    h('button', { type: 'button', onclick: async () => { const note = prompt('Reason for rejecting this count:'); if (!note?.trim()) return; try { ok(await pc.rpc('sign_off_cash_count', { p_count_id: r.id, p_accept: false, p_note: note.trim() })); await reload(); draw(); } catch (e) { alert(e.message || String(e)); } } }, 'Reject')) : '';
  const countRows = pettyCounts.map(r => ({ ...r, holder: pettyHolderName(r.holder_user_id), differenceLabel: money(r.difference), state: h('span', { className: 'status-badge ' + (r.status === 'signed_off' ? 'good' : r.status === 'rejected' ? 'muted' : 'warn') }, r.status), action: countAction(r) }));
  return [heading, h('div', { className: 'grid kpi-grid' }, h('div', { className: 'card' }, h('span', { className: 'eyebrow' }, 'CASH ON HAND'), h('div', { className: 'big' }, `AED ${money(pettyCashBalance() || 0)}`), h('p', {}, `${people.length} approved holder(s)`)), h('div', { className: 'card' }, h('span', { className: 'eyebrow' }, 'TOP-UPS'), h('div', { className: 'big' }, `${pettyTopups.filter(x => x.status === 'pending').length}`), h('p', {}, 'Pending approval'))), topupForm, h('div', { className: 'section-heading' }, h('div', {}, h('h3', {}, 'Top-up register'), h('p', {}, 'Every request, decision and payment remains visible.'))), topupRows.length ? table([['Holder', r => r.holder], ['Branch', r => r.branch || 'Company-wide'], ['Amount', r => money(r.amount), 1], ['Maker', r => r.maker], ['Status', r => r.state], ['Created', r => new Date(r.created_at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })], ['', r => r.action]], topupRows) : h('p', { className: 'msg' }, 'No top-up requests yet.'), countForm, h('div', { className: 'section-heading' }, h('div', {}, h('h3', {}, 'Cash-count register'), h('p', {}, 'Differences are calculated against the Petty Cash transaction ledger before sign-off.'))), countRows.length ? table([['Holder', r => r.holder], ['Count date', r => nice(r.counted_on)], ['Expected', r => money(r.expected_amount), 1], ['Counted', r => money(r.counted_amount), 1], ['Difference', r => r.differenceLabel, 1], ['Status', r => r.state], ['', r => r.action]], countRows) : h('p', { className: 'msg' }, 'No cash counts recorded yet.')];
}

const screens = {
  Company: () => companyScreen(),
  Administration: () => administrationScreen(),
  Procurement: () => procurementScreen(),
  'Petty Cash': () => pettyCashControlScreen(),
  'Sign documents': () => window.WoflSign({ h, sb }),
  Payroll: () => window.WoflPayroll({ h, ok, field, table, money, today, pc, desk: { sb, saveSetup, reload, setup: () => setup,
    accounts: () => erpLedger.accounts, branches: () => erpCore.branches, postingImpactPreview,
    // the monthly cashflow's daily balances, with the payroll screen's unsaved lines applied
    cash: (m, draft) => plan && books.monthly({ setup: { ...setup, suppliers }, bank, bills, cheques: cheques || [] }, draft(plan), budget || [], m, today()).days } }),
  Changes() {
    const [vl, view] = field('Show', '', ['To review', 'All recent']);
    view.value = changeView; view.onchange = () => { changeView = view.value; draw(); };
    const rows = changeView === 'To review' ? changes.waiting : changes.latest, msg = h('span', { className: 'msg', role: 'status' });
    const mark = async ids => { try { ok(await sb.rpc('cd_review', { p_ids: ids })); await loadChanges(); draw(); } catch (e) { msg.textContent = e.message; } };
    const what = c => { const r = c.new || c.old || {}; return [h('b', {}, `${AREAS[c.table_name] || c.table_name} ${{ INSERT: 'added', UPDATE: 'changed', DELETE: 'deleted' }[c.action]}`), h('div', {}, String(r.payee || r.name || r.supplier || r.key || r.invoice_no || r.day || ''))]; };
    const detail = c => { const l = changeLines(c); return l.length > 4 ? h('details', {}, h('summary', {}, `${l.length} values`), l.map(x => h('div', {}, x))) : l.map(x => h('div', {}, x)); };
    const review = c => c.reviewed_at ? `Reviewed by ${c.reviewed_by || ''}` : c.by_id === me ? 'Waiting for the other user' : h('button', { type: 'button', onclick: () => mark([c.id]) }, 'Mark reviewed');
    return [h('div', { className: 'card grid' }, vl),
      changeView === 'To review' && rows.length ? h('div', { className: 'bar' }, h('button', { type: 'button', onclick: e => { if (e.target.textContent.startsWith('Tap')) mark(rows.map(c => c.id)); else e.target.textContent = `Tap again to mark ${rows.length} reviewed`; } }, 'Mark all reviewed'), msg) : msg,
      rows.length ? table([['When', c => new Date(c.at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })], ['Who', c => (c.by_email || '').split('@')[0]], ['What', what], ['Before → after', detail], ['Review', review]], rows)
        : h('p', {}, changeView === 'To review' ? 'Nothing waiting for your review.' : 'No changes recorded yet.')];
  },
  Reports: () => reportsScreen(),
  Journal: () => journalScreen(),
  Home() {
    const period = /^\d{4}-\d{2}$/.test(homePeriod) ? homePeriod : today().slice(0, 7);
    if (homeBranchFilter && !salesBranches().includes(homeBranchFilter)) homeBranchFilter = '';
    const branchMatch = row => !homeBranchFilter || row.branch === homeBranchFilter;
    const m = sales.filter(s => s.day.startsWith(period) && branchMatch(s));
    const show = key => { drill = drill === key ? '' : key; draw(); main.querySelector('#drill')?.scrollIntoView({ block: 'nearest' }); };
    const daily = key => [...m.reduce((out, row) => out.set(row.day, (out.get(row.day) || 0) + key(row)), new Map()).values()];
    const card = (key, t, v, trend = [], note = '') => h('button', { type: 'button', className: 'card' + (drill === key ? ' on' : ''), ariaExpanded: String(drill === key), onclick: () => show(key) },
      h('div', { className: 'metric-head' }, h('span', {}, t), trend.length ? h('span', { className: 'metric-live' }, 'LIVE') : ''),
      h('div', { className: 'metric-row' }, h('div', { className: 'big' }, money(v)), sparkline(trend)), note ? h('small', { className: 'metric-note' }, note) : '');
    const go = name => row => { tab = name; draw(row); };
    const [periodLabel, periodPick] = field('Period', 'month'); periodPick.value = period; periodPick.onchange = () => { homePeriod = periodPick.value || today().slice(0, 7); draw(); };
    const [branchLabel, branchPick] = field('Branch', '', ['', ...salesBranches()]); branchPick.value = homeBranchFilter; branchPick.onchange = () => { homeBranchFilter = branchPick.value; draw(); };
    const clearFilters = h('button', { type: 'button', className: 'chip', disabled: !homeBranchFilter && period === today().slice(0, 7), onclick: () => { homePeriod = today().slice(0, 7); homeBranchFilter = ''; draw(); } }, 'Reset view');
    const dashboardFilters = h('section', { className: 'dashboard-filters card' }, h('div', {}, h('span', { className: 'eyebrow' }, 'CONTROL VIEW'), h('strong', {}, 'Dashboard filters'), h('p', {}, 'Operational metrics follow the selected period and branch. Account balances remain company-wide.')), h('div', { className: 'dashboard-filter-fields' }, periodLabel, branchLabel, clearFilters));
    const pettyHeldPanel = () => {
      if (!pettyCashRows) return h('div', { className: 'card erp-notice' }, h('b', {}, 'Petty Cash balance is not connected'), h('p', {}, 'Sign in as a Petty Cash administrator, then reload Finance Desk to reconcile cash held by each person.'));
      const rows = pettyCashPeople();
      return h('div', { className: 'cash-held-panel' },
        h('div', { className: 'section-heading' }, h('div', {}, h('span', { className: 'eyebrow' }, 'PETTY CASH RECONCILIATION'), h('h3', {}, 'Cash held by person'), h('p', {}, `Finance Desk Cash on Hand is linked to Petty Cash · total AED ${money(pettyCashBalance())}`))),
        rows.length ? table([['Person / account', r => r.name], ['Received', r => money(r.received), 1], ['Spent', r => money(r.spent), 1], ['Transferred out', r => money(r.transferred), 1], ['Cash on hand', r => money(r.balance), 1]], rows) : h('div', { className: 'card' }, h('p', { className: 'msg' }, 'No active Petty Cash balances were found.')));
    };
    const openBill = b => { tab = 'Procurement'; procVendorId = String(suppliers.find(s => s.name === b.supplier)?.id || ''); openVendor = b.supplier; mode = ''; draw(b); };
    const dueCheques = cheques ? cheques.filter(c => chequeStatus(c) === 'Pending' && (c.revised || c.day) <= later(30) && branchMatch(c)) : [];
    const latest = list => [...list].sort((a, b) => b.day.localeCompare(a.day));
    const salesList = list => table([['Date', r => nice(r.day)], ['Branch', r => r.branch], ['Gross', r => money(gross(r)), 1], ['Commission', r => money(gross(r) - net(r)), 1], ['Net', r => money(net(r)), 1]], latest(list), go('Sales'));
    const billList = list => table([['Vendor', b => b.supplier], ['Invoice', b => b.invoice_no], ['Due', b => nice(dueDate(b))], ['Amount', b => money(b.amount), 1], ['Owing', b => money(owing(b)), 1], ['Status', billStatus]],
      [...list].sort((a, b) => dueDate(a).localeCompare(dueDate(b))), openBill);
    // the entries behind the opened figure
    const detail = () => {
      if (!drill) return [];
      const [kind, name] = [drill.split(':')[0], drill.slice(drill.indexOf(':') + 1)];
      let title, note = '', body, count;
      if (kind === 'account') {
        const a = setup.accounts.find(x => x.name === name); if (!a) return [];
        if (name.toLowerCase() === 'cash on hand' && pettyCashRows) {
          const rows = pettyCashPeople(); title = 'Petty Cash held by person'; count = rows.length;
          note = `Reconciled from Petty Cash · total AED ${money(pettyCashBalance())}`;
          body = table([['Person / account', r => r.name], ['Received', r => money(r.received), 1], ['Spent', r => money(r.spent), 1], ['Transferred out', r => money(r.transferred), 1], ['Cash on hand', r => money(r.balance), 1]], rows);
        } else {
        let run = +a.opening;
        const after = new Map(), list = bank.filter(b => b.account === name).sort((x, y) => x.day.localeCompare(y.day));
        for (const b of list) after.set(b, run += (+b.money_in || 0) - (+b.money_out || 0));
        title = name + ' entries'; count = list.length; note = `Opening balance ${money(a.opening)}`;
        body = table([['Date', r => nice(r.day)], ['Type', r => r.type], ['Payee / notes', r => r.payee || r.notes], ['In', r => r.money_in ? money(r.money_in) : '', 1], ['Out', r => r.money_out ? money(r.money_out) : '', 1], ['Balance', r => money(after.get(r)), 1]], [...list].reverse(), go('Bank'));
        }
      } else if (kind === 'sales' || kind === 'net' || kind === 'branch') {
        const list = kind === 'branch' ? m.filter(s => s.branch === name) : m;
        title = (kind === 'branch' ? name + ' sales' : 'Sales') + ' this month'; count = list.length; body = salesList(list);
        note = `Gross ${money(sum(list.map(gross)))} · Commission ${money(sum(list.map(s => gross(s) - net(s))))} · Net ${money(sum(list.map(net)))}`;
      } else if (kind === 'cash') {
        const list = waiting(); title = 'Cash not yet deposited'; count = list.length;
        body = table([['Date', r => nice(r.day)], ['Branch', r => r.branch], ['Cash', r => money(cash(r)), 1]], latest(list), go('Sales'));
      } else if ((kind === 'unpaid' || kind === 'overdue') && bills) {
        const list = bills.filter(b => kind === 'unpaid' ? owing(b) > 0 : billStatus(b) === 'OVERDUE');
        title = kind === 'unpaid' ? 'Unpaid bills' : 'Overdue bills'; count = list.length; body = billList(list);
      } else if (kind === 'cheques' && cheques) {
        title = 'Cheques due in 30 days'; count = dueCheques.length;
        body = table([['Payee', c => c.payee], ['No.', c => c.cheque_no], ['Due', c => nice(c.revised || c.day)], ['Amount', c => money(c.amount), 1]], [...dueCheques].sort((a, b) => (a.revised || a.day).localeCompare(b.revised || b.day)), go('Cheques'));
      } else return [];
      return [h('section', { id: 'drill' }, h('div', { className: 'bar' }, h('h3', {}, title), h('button', { type: 'button', onclick: () => show(drill) }, 'Close')),
        note ? h('p', {}, note) : '', count ? [h('p', {}, `${count} ${count === 1 ? 'entry' : 'entries'}. Tap one to open it.`), body] : h('p', {}, 'No entries.'))];
    };
    const branchTable = () => {
      const list = setup.branches.filter(b => !inactive().includes(b) || m.some(s => s.branch === b));
      return table([['Branch', b => b], ['Gross', b => money(sum(m.filter(s => s.branch === b).map(gross))), 1], ['Net', b => money(sum(m.filter(s => s.branch === b).map(net))), 1]], list, b => show('branch:' + b));
    };
    const welcome = h('section', { className: 'welcome-panel' },
      h('div', { className: 'welcome-copy' }, h('span', { className: 'eyebrow' }, 'OPERATIONS OVERVIEW'), h('h2', {}, `Good ${new Date().getHours() < 12 ? 'morning' : new Date().getHours() < 18 ? 'afternoon' : 'evening'}`), h('p', {}, `${setup.company?.name || 'WOFL'} · ${nice(today())}`), h('p', { className: 'welcome-note' }, 'Your finance desk is ready. Review the latest position, approvals and cash movements below.')),
      h('div', { className: 'welcome-actions' }, h('button', { type: 'button', className: 'main', onclick: () => { tab = 'Bank'; draw(); } }, '+ Record bank entry'), h('button', { type: 'button', onclick: () => { tab = 'Reports'; draw(); } }, 'Open reports')));
    return [welcome, dashboardFilters, h('div', { className: 'section-heading' }, h('div', {}, h('span', { className: 'eyebrow' }, 'LIVE POSITION'), h('h3', {}, 'Business snapshot'), h('p', {}, 'Select any metric to open its underlying entries.'))), h('div', { className: 'grid kpi-grid' }, setup.accounts.map(a => card('account:' + a.name, isPettyCashAccount(a) && pettyCashRows ? 'Cash on Hand · Petty Cash' : a.name + ' balance', balance(a), [], 'Company-wide')),
      card('sales', 'Sales this period', sum(m.map(gross)), daily(gross), homeBranchFilter || 'All branches'), card('net', 'Net after commission', sum(m.map(net)), daily(net), 'After channel commission'), card('cash', 'Cash not yet deposited', sum(waiting().filter(branchMatch).map(cash)), daily(s => waiting().some(x => x.day === s.day && branchMatch(x)) ? cash(s) : 0), 'Needs deposit matching'),
      bills ? [card('unpaid', 'Bills unpaid', sum(bills.filter(branchMatch).map(b => Math.max(0, owing(b)))), [], 'Selected branch'), card('overdue', 'Bills overdue', sum(bills.filter(b => branchMatch(b) && billStatus(b) === 'OVERDUE').map(owing))),
        card('cheques', 'Cheques due in 30 days', sum(dueCheques.map(c => c.amount)), [], 'Selected branch')] : []),
    pettyHeldPanel(),
    h('div', { className: 'section-heading' }, h('div', {}, h('span', { className: 'eyebrow' }, 'CONTROL CENTRE'), h('h3', {}, 'Company and branch setup'), h('p', {}, 'Keep the master records that power every module in one place.'))), companyDetails(), ...branchDetails(),
    ...(tracking() ? [h('div', { className: 'section-heading' }, h('div', {}, h('span', { className: 'eyebrow' }, 'PERFORMANCE'), h('h3', {}, 'Branch performance'))), branchTable()] : []), ...detail()];
  },
  Monthly(row) {
    // months with a budget or planned entries are quick choices; any valid month can also be opened directly
    const forecastPlanList = forecastPlans(), activeForecast = selectedForecastPlan(), calendarSetup = setupForForecastPlan(activeForecast);
    const budgetRows = budgetForForecastPlan(activeForecast), planRows = plan || [];
    const knownMonths = [...new Set([...budgetRows, ...planRows.filter(p => p.day >= (calendarSetup.opening?.start || '2026-10-01'))].map(b => b.day.slice(0, 7)))].sort();
    const [ml, pick] = monthField('Select month', knownMonths);
    const [jl, jump] = field('Open any month', 'month');
    jump.min = (setup.opening?.start || '2026-10-01').slice(0, 7);
    const requestedMonth = /^\d{4}-\d{2}$/.test(month) ? month : '';
    if (requestedMonth) jump.value = requestedMonth;
    else if ([...pick.options].some(o => o.value === today().slice(0, 7))) pick.value = today().slice(0, 7);
    const m = requestedMonth || pick.value || today().slice(0, 7);
    pick.onchange = () => { month = pick.value; jump.value = month; dayPick = ''; draw(); };
    jump.onchange = () => {
      if (!/^\d{4}-\d{2}$/.test(jump.value)) return;
      if (jump.value < jump.min) return void (jump.value = jump.min);
      month = jump.value; pick.value = knownMonths.includes(month) ? month : ''; dayPick = ''; draw();
    };
    const [vl, view] = field('Calendar view', '', [['both', 'Forecast + live'], ['forecast', 'Forecast only'], ['live', 'Live only']]);
    view.value = calendarView; view.onchange = () => { calendarView = view.value || 'both'; draw(); };
    const [cpl, calendarPlan] = field('Forecast plan', '', forecastPlanList.map(p => [p.id, `${p.name || `${p.year} Forecast`} · ${planMonths(p).length} months`]));
    calendarPlan.value = activeForecast?.id || '';
    calendarPlan.onchange = () => { forecastPlanId = calendarPlan.value; month = ''; dayPick = ''; draw(); };
    const r = books.monthly({ setup: { ...calendarSetup, suppliers }, bank, bills, cheques }, planRows, budgetRows, m, today());
    const day = row ? row.day : dayPick.startsWith(m) ? dayPick : today().startsWith(m) ? today() : m + '-01', d = r.days.find(x => x.day === day);
    const glance = [['Opening balance', 'opening'], ['Sales receipts', 'receipts'], ['Other money in', 'other'], ['Total money in', 'inflows'], ['Payments and bills', 'pay'], ['Cheques', 'chq'], ['Commission', 'fee'], ['Total money out', 'outflows'], ['Closing balance', 'closing']];
    const low = r.days.reduce((a, x) => x.live < a.live ? x : a);
    const outs_ = planRows.filter(p => p.kind !== 'in' && p.status === 'Scheduled'), stillDue = books.remaining(outs_, bank, p => p.ref || 'P' + p.id);
    const todayDue = sum(outs_.filter(p => p.day === today() && p.day.startsWith(m)).map(p => stillDue.get(p)));
    const show = v => v ? money(v) : '';
    const chip = (text, go) => h('button', { type: 'button', className: 'chip', onclick: e => { e.stopPropagation(); go(); } }, text);
    // drag a chip to another day (mouse only, so touch scrolling is not disturbed); clicking still opens it
    const mouse = matchMedia('(pointer: fine)').matches;
    let held = null;
    const drag = (el, item) => {
      if (!mouse) return el;
      el.draggable = true; el.title = 'Click to open, or drag to another day';
      el.ondragstart = e => { held = item; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', el.textContent); };
      el.ondragend = () => { held = null; };
      return el;
    };
    // only payments with nothing paid yet can be dragged; receipts and cheques are changed by clicking
    const remarks = x => [...x.planned.filter(p => p.status === 'Scheduled').map(p => {
      const left = p.kind === 'in' ? p.amount : stillDue.get(p);
      const el = chip(`${money(p.amount)} ${p.payee}` + (left <= 0.005 ? ' · Paid' : left < p.amount - 0.005 ? ` · ${money(left)} left` : ''), () => draw(p));
      return p.kind !== 'in' && unpaidNow.get(p) >= p.amount - 0.005 ? drag(el, { id: p.id, from: x.day, was: p.day, text: `${p.payee} ${money(p.amount)}` }) : el;
    }), ...x.cheques.map(c => chip(`${money(c.amount)} Cheque ${c.payee}`, () => { tab = 'Cheques'; draw(c); }))];
    const drop = async (item, to) => {
      try {
        await write('cd_plan', { day: to }, item.id);
        moved = { ...item, to, month: m }; dayPick = to; await reload(); draw();
      } catch (e) { alert(e.message); }
    };
    const undoMove = async () => {
      const x = moved;
      try { await write('cd_plan', { day: x.was }, x.id); moved = null; dayPick = x.from; await reload(); draw(); }
      catch (e) { alert(e.message); }
    };
    const fresh = on => ({ day: on, kind: 'out', status: 'Scheduled' });
    // entry for the chosen day
    const [dl, date] = field('Date', 'date'), [kl, kind] = field('Type', '', ['out', 'in']), [pl, payee] = field('Payee / description'), [al, amount] = field('Amount', 'number');
    const [cl, category] = accountField('Account (chart of accounts)'), [sl, site] = field('Site', '', ['', ...active(setup.sites)]), [tl, status] = field('Status', '', ['Scheduled', 'Postponed', 'Cancelled']), [rl, ref] = field('Invoice / ref'), [nl, notes] = field('Notes');
    date.value = day;
    const edit = row?.id && !row.typed ? row : null;
    if (row && !row.typed) setValues([[kind, row.kind], [payee, row.payee], [amount, row.amount], [category, row.category], [site, row.site], [status, row.status], [ref, row.ref], [notes, row.notes]]);
    const same = (x, y) => String(x || '').trim().toLowerCase() === String(y || '').trim().toLowerCase();
    const names = h('datalist', { id: 'plan-payees' }, [...new Set([...suppliers.map(s => s.name), ...owed.map(o => o.payee), ...planRows.map(p => p.payee)])].sort().map(v => new Option(v)));
    payee.setAttribute('list', 'plan-payees');
    const hint = h('p');
    const known = () => {
      const sup = suppliers.find(s => same(s.name, payee.value)), past = [...bank, ...planRows].filter(x => same(x.payee, payee.value)).sort((a, b) => b.day.localeCompare(a.day));
      const last = key => past.find(x => x[key])?.[key] || '';
      const typedDue = books.remaining(owed, bank, o => 'O' + o.id), balance = owed.find(o => same(o.payee, payee.value) && typedDue.get(o) > 0);
      const due = sum(bills.filter(b => same(b.supplier, payee.value)).map(b => Math.max(0, owing(b)))) + sum(owed.filter(o => same(o.payee, payee.value)).map(o => typedDue.get(o)));
      return { category: sup?.category || last('category'), site: last('site'), ref: balance ? 'O' + balance.id : '', due };
    };
    const tell = () => { hint.textContent = payee.value ? [category.value || 'No category', site.value || 'Shared', 'Owed ' + money(known().due)].join(' · ') : 'Choose a payee and enter the amount.'; };
    // fill only empty boxes or ones the app filled itself, never something typed
    const auto = new Map(edit ? [] : [category, site, ref].map(i => [i, i.value]));
    payee.onchange = () => {
      const k = known();
      for (const [i, v] of [[category, k.category], [site, k.site], [ref, k.ref]]) if (!i.value || i.value === auto.get(i)) { setValues([[i, v]]); auto.set(i, i.value); }
      tell();
    };
    category.onchange = site.onchange = tell; tell();
    const f = form([h('b', {}, edit ? 'Edit entry' : 'Add payment or receipt'), h('div', { className: 'grid' }, dl, pl, al), hint, h('details', {}, h('summary', {}, 'More details (filled automatically)'), h('div', { className: 'grid' }, kl, cl, sl, tl, rl, nl)), names], async () => {
      if (!date.value || !payee.value.trim() || !(+amount.value > 0)) throw new Error('Enter date, payee and amount.');
      await write('cd_plan', { day: date.value, kind: kind.value, payee: payee.value.trim(), amount: +amount.value, category: category.value || null, site: site.value || null, status: status.value, ref: ref.value.trim() || null, notes: notes.value || null }, edit?.id);
      dayPick = date.value; month = date.value.slice(0, 7);
    }, edit && (async () => { ok(await sb.from('cd_plan').delete().eq('id', edit.id)); }));
    if (edit && row.kind !== 'in') f.lastChild.append(h('button', { type: 'button', onclick: () => { tab = 'Bank'; draw({ day: today(), account: setup.accounts[0].name, type: 'Supplier payment', category: row.category, site: row.site, payee: row.payee, ref: row.ref || 'P' + row.id, money_out: row.amount }); } }, 'Record as paid'));
    const note = x => h('p', {}, x);
    const amt = v => h('span', { className: v < -0.005 ? 'neg' : '' }, money(v));
    // forecast is the plan; live is the bank up to today and the expected figures after it
    const planIn = x => x.sales + x.other, planOut = x => x.sched + x.chq + x.fee;
    const moneyIn = x => x.receipts + x.otherIn + x.expSales - x.expFee + x.expIn, moneyOut = x => x.paid + x.paidChq + x.dueSched + x.dueChq;
    const weekday = d => new Date(d + 'T00:00').toLocaleDateString('en-GB', { weekday: 'short' });
    const dayTable = () => {
      const showForecast = calendarView !== 'live', showLive = calendarView !== 'forecast';
      const cols = [['Date', x => [`${weekday(x.day)} ${+x.day.slice(8)}`, x.day === today() ? h('small', {}, 'Today') : '']]];
      if (showForecast) cols.push(['In', x => show(planIn(x)), 1], ['Out', x => show(planOut(x)), 1], ['Balance', x => amt(x.forecast), 1]);
      if (showLive) cols.push(['In', x => show(moneyIn(x)), 1], ['Out', x => show(moneyOut(x)), 1], ['Balance', x => amt(x.live), 1]);
      cols.push(['Payments and cheques', x => h('div', { className: 'items' }, remarks(x))]);
      const el = table(cols,
        r.days, x => { dayPick = x.day; draw(fresh(x.day)); });
      el.classList.add('days');
      const head = el.querySelector('thead tr'), date = head.firstChild, items = head.lastChild;
      date.rowSpan = items.rowSpan = 2;
      head.before(h('tr', {}, date,
        showForecast ? h('th', { colSpan: 3, className: 'group' }, 'Forecast (plan)') : [],
        showLive ? h('th', { colSpan: 3, className: 'group live' }, 'Live') : [], items));
      el.querySelectorAll('tbody tr').forEach((tr, i) => {
        const d = r.days[i].day;
        if (['Sat', 'Sun'].includes(weekday(d))) tr.classList.add('weekend');
        if (d === today()) tr.classList.add('today');
        // only today or later accepts a drop, the same rule as Reschedule
        const fits = () => held && held.from !== d && d >= today();
        tr.ondragover = e => { if (fits()) { e.preventDefault(); tr.classList.add('drop'); } };
        tr.ondragleave = e => { if (!tr.contains(e.relatedTarget)) tr.classList.remove('drop'); };
        tr.ondrop = e => { e.preventDefault(); tr.classList.remove('drop'); if (fits()) { const item = held; held = null; drop(item, d); } };
      });
      const tot = f => h('td', { className: 'n' }, money(sum(r.days.map(f)))), end = k => h('td', { className: 'n' }, amt(r.days.at(-1)[k]));
      const foot = [h('td', { className: 'first' }, 'Total')];
      if (showForecast) foot.push(tot(planIn), tot(planOut), end('forecast'));
      if (showLive) foot.push(tot(moneyIn), tot(moneyOut), end('live'));
      foot.push(h('td'));
      el.firstChild.append(h('tfoot', {}, h('tr', {}, foot)));
      return el;
    };
    const sched = planRows.filter(p => p.status === 'Scheduled' && p.kind !== 'in'), left = books.remaining(sched, bank, p => p.ref || 'P' + p.id);
    const booked = ref => sum(sched.filter(p => p.day >= today() && p.ref?.toLowerCase() === ref.toLowerCase()).map(p => left.get(p)));
    const balances = books.remaining(owed, bank, o => 'O' + o.id);
    // what pending cheques already cover, invoice by invoice
    const onCheque = new Map();
    for (const c of cheques.filter(c => chequeStatus(c) === 'Pending')) {
      let room = +c.amount;
      for (const ref of String(c.bill_refs || '').split(',').map(x => x.trim().toLowerCase()).filter(Boolean)) {
        const bill = bills.find(x => x.invoice_no.toLowerCase() === ref);
        if (!bill) continue;
        const had = onCheque.get(ref)?.amount || 0, take = Math.max(0, Math.min(room, owing(bill) - had));
        room -= take; onCheque.set(ref, { amount: had + take, cheque: c });
      }
    }
    // Include the ERP vendor-bill register as well as legacy cd_bills. Direct
    // bills and posted ERP bills are payable evidence, so they must be
    // schedulable here even when no legacy bill row exists.
    const erpStatus = new Map((erpProcurement.paymentStatus || []).map(x => [String(x.vendor_bill_id), x]));
    const erpOwe = erpProcurement.loaded ? (erpProcurement.bills || [])
      .filter(b => ['submitted', 'approved', 'posted'].includes(String(b.status || '').toLowerCase()))
      .map(b => {
        const status = erpStatus.get(String(b.id)), outstanding = Math.round((+(status?.outstanding_amount ?? b.total_amount) || 0) * 100) / 100;
        const supplier = suppliers.find(s => String(s.id) === String(b.vendor_id));
        return outstanding > 0.005 ? { payee: supplier?.name || `Vendor ${b.vendor_id}`, ref: b.invoice_no || `ERP-${b.id}`, due: b.due_date || b.invoice_date || today(), owe: outstanding, site: branchName(b.branch_id), category: supplier?.category, erpBillId: b.id } : null;
      }).filter(Boolean) : [];
    const owe = [...bills.filter(b => owing(b) > 0).map(b => ({ payee: b.supplier, ref: b.invoice_no, due: dueDate(b), owe: owing(b), site: b.branch, category: suppliers.find(s => s.name === b.supplier)?.category })),
      ...erpOwe,
      ...owed.filter(o => balances.get(o) > 0).map(o => ({ payee: o.payee, ref: 'O' + o.id, due: o.day, owe: balances.get(o) }))]
      .map(x => { const c = onCheque.get(x.ref.toLowerCase()), set = booked(x.ref); return { ...x, set, cheque: c?.cheque, chq: c?.amount || 0, free: Math.max(0, Math.round((x.owe - (c?.amount || 0) - set) * 100) / 100) }; })
      .sort((a, b) => a.due.localeCompare(b.due));
    // one row for every vendor still owed
    const groups_ = new Map();
    for (const x of owe) { const k = x.payee.trim().toLowerCase(); (groups_.get(k) || groups_.set(k, []).get(k)).push(x); }
    const vendorsOwed = [...groups_].map(([key, items]) => ({ key, items, payee: items[0].payee, owe: sum(items.map(x => x.owe)), chq: sum(items.map(x => x.chq)), set: sum(items.map(x => x.set)), free: sum(items.map(x => x.free)) }))
      .sort((a, b) => b.owe - a.owe || a.payee.localeCompare(b.payee));
    const schedule = x => x.cheque && !x.free ? (tab = 'Cheques', draw(x.cheque))
      : draw({ day: today(), kind: 'out', payee: x.payee, amount: x.free || '', ref: x.ref, site: x.site, category: x.category, status: 'Scheduled' });
    const open = groups_.get(oweOpen);
    const move = p => {
      const to = h('input', { type: 'date', min: today(), value: today() }), msg = h('span', { className: 'msg' });
      const save = async change => { try { ok(await sb.from('cd_plan').update(change).eq('id', p.id)); await reload(); draw(); } catch (e) { msg.textContent = e.message; } };
      const found = p.kind !== 'in' && suggested.get(p.id);
      const hint = found ? h('div', { className: 'suggest' }, h('span', {}, `${found.sure ? 'Likely paid' : 'Possibly paid'}: ${lineText(found.line)}`),
        h('button', { type: 'button', className: 'main', onclick: async e => {
          e.target.disabled = true;
          try { await write('cd_bank', planChange(p)(found.line), found.line.id); await reload(); draw(); }
          catch (err) { msg.textContent = err.message; e.target.disabled = false; }
        } }, 'Match')) : [];
      const g = p.kind !== 'in' && groupOf(p);
      const together = g ? h('div', { className: 'suggest' }, h('span', {}, `${g.items.length > 1 ? 'Possibly paid together' : 'Possibly paid in parts'}: ${groupText(g)}`),
        h('button', { type: 'button', className: 'main', onclick: async e => {
          e.target.disabled = true;
          try { await matchGroup(g.items, g.lines); await reload(); draw(); }
          catch (err) { msg.textContent = err.message; e.target.disabled = false; }
        } }, g.items.length > 1 ? `Match all ${g.items.length}` : `Match ${g.lines.length} entries`)) : [];
      return h('div', { className: 'bar' }, h('span', {}, `${nice(p.day)} · ${p.payee} · ${money(p.left)}`), hint, together, p.kind !== 'in' && bank.some(b => b.plan_id === p.id) ? chip('Unmatch', () => unmatchReceipt(p)) : [], to,
        h('button', { type: 'button', onclick: () => { if (to.value >= today()) save({ day: to.value }); } }, 'Reschedule'),
        h('button', { type: 'button', onclick: e => { if (e.target.textContent === 'Cancel it') e.target.textContent = 'Tap again'; else save({ status: 'Cancelled' }); } }, 'Cancel it'), msg, p.kind === 'in' ? matchReceipt(p) : matchPlan(p));
    };
    // match a lapsed entry or a late cheque to money already out of the bank
    const lc = v => String(v || '').trim().toLowerCase(), keyOf = p => lc(p.ref || 'P' + p.id);
    const keys = new Set(sched.map(keyOf)), invoices = new Set(bills.map(b => lc(b.invoice_no)));
    const free = bank.filter(b => +b.money_out && !b.plan_id && !['Cheque cleared', 'Inter-account transfer'].includes(b.type));
    const lineText = (b, side = 'money_out') => `${nice(b.day)} · ${money(b[side])} · ${b.payee || b.category || b.type}${b.ref ? ' · ' + b.ref : ''}`;
    const matcher = (label, amount, lines, change, exact, side = 'money_out', title = 'Match with bank entries', who = '') => {
      const gap = b => Math.abs(b[side] - amount), theirs = b => books.samePayee(who, b.payee) ? 0 : 1;
      // this payee first, then the closest amount; every line can be searched
      const rows = [...lines].sort((a, b) => theirs(a) - theirs(b) || gap(a) - gap(b) || b.day.localeCompare(a.day)).map(b => ({ b, box: h('input', { type: 'checkbox' }) }));
      const plain = v => String(v).toLowerCase().replace(/,/g, '');
      const search = h('input', { type: 'search', placeholder: 'Search payee, amount or date', ariaLabel: 'Search bank entries' }), more = h('p', { className: 'hint' });
      const narrow = () => {
        const words = plain(search.value).split(/\s+/).filter(Boolean);
        let hits = 0;
        for (const x of rows) {
          const hit = words.every(w => plain(lineText(x.b, side)).includes(w));
          if (hit) hits++;
          // ticked lines stay in view, so nothing is matched unseen
          x.el.style.display = x.box.checked || (hit && hits <= 40) ? '' : 'none';
        }
        more.textContent = !hits ? 'No entries found.' : hits > 40 ? `Showing 40 of ${hits}. Search to narrow them.` : '';
      };
      const total = () => sum(rows.filter(x => x.box.checked).map(x => x.b[side]));
      const info = h('b'), msg = h('span', { className: 'msg' });
      const go = h('button', { type: 'button', onclick: async () => {
        const ticked = rows.filter(x => x.box.checked);
        if (!ticked.length) return void (msg.textContent = 'Tick at least one entry.');
        // a cheque clears in full, so its entries must add up to it
        if (exact && Math.abs(total() - amount) > 0.005) return void (msg.textContent = 'Ticked total must equal the cheque amount.');
        go.disabled = true;
        try { for (const x of ticked) await write('cd_bank', change(x.b), x.b.id); await reload(); draw(); }
        catch (e) { msg.textContent = e.message + ' Some entries may be matched; reload and check.'; }
      } }, 'Match ticked');
      const list = h('div', { onchange: () => { info.textContent = `Ticked ${money(total())} of ${money(amount)}`; narrow(); } },
        rows.map(x => x.el = h('label', { className: 'pick' }, x.box, lineText(x.b, side))));
      search.oninput = narrow; narrow();
      return h('div', {}, label ? h('div', {}, label) : [], h('details', {}, h('summary', {}, title), search, list, more, h('div', { className: 'bar' }, go, info, msg)));
    };
    // keep any reference that gets replaced
    const reref = (b, ref) => ({ ref, notes: b.ref && b.ref !== ref ? `${b.notes || ''} (was ref ${b.ref})`.trim() : b.notes });
    const planChange = p => b => ({ plan_id: p.id, ...(p.ref ? reref(b, p.ref) : {}) });
    const named = b => String(b.ref || '').split(',').map(lc).filter(Boolean);
    const open_ = free.filter(b => !named(b).some(k => keys.has(k)));
    const matchPlan = p => matcher('', p.left, open_, planChange(p), false, 'money_out', 'Other bank entries', p.payee);
    // lapsed payments are shown in their own month; suggestions look at all of them, so no line is offered twice
    const suggested = books.suggest(r.lapsed, open_), lapsed = r.lapsed.filter(p => p.day.startsWith(m));
    // parts and combined payments are worked out month by month, from what no exact single match needs
    const exact = [...suggested].filter(([id, x]) => Math.abs(x.line.money_out - r.lapsed.find(p => p.id === id).left) < 0.005);
    const taken = new Set(exact.map(([, x]) => x.line));
    const groups = books.suggestGroups(lapsed.filter(p => !exact.some(([id]) => id === p.id)), open_.filter(b => !taken.has(b)));
    // a nearly-right single guess gives way to an exact combination
    for (const g of groups) { for (const p of g.items) suggested.delete(p.id); for (const [id, x] of suggested) if (g.lines.includes(x.line)) suggested.delete(id); }
    const groupOf = p => groups.find(g => g.items.some(x => x.id === p.id));
    const marker = /\s*\[matched together(?:, was ref (.*?))?\]$/;
    // one payment, several bank lines: each line is linked to it. One line, several payments: the line names them all.
    const matchGroup = async (items, lines) => {
      if (items.length === 1) { for (const b of lines) await write('cd_bank', planChange(items[0])(b), b.id); return; }
      const b = lines[0], oldest = [...items].sort((x, y) => x.day.localeCompare(y.day));
      await write('cd_bank', { ref: oldest.map(p => p.ref || 'P' + p.id).join(', '), notes: `${b.notes || ''} [matched together${b.ref ? `, was ref ${b.ref}` : ''}]`.trim() }, b.id);
    };
    const ungroup = async line => {
      const found = String(line.notes || '').match(marker);
      await write('cd_bank', { ref: found?.[1] || null, notes: String(line.notes || '').replace(marker, '') || null }, line.id);
    };
    const groupText = g => g.items.length > 1 ? `${g.items.map(p => `${p.payee} ${money(p.left)}`).join(' + ')} = bank ${lineText(g.lines[0])}`
      : `${g.items[0].payee} ${money(g.items[0].left)} = ${g.lines.map(b => lineText(b)).join('  +  ')}`;
    const sheetOf = (title, hintText, ...body) => {
      const sheet = h('div', { className: 'over', role: 'dialog' }, h('div', {},
        h('div', { className: 'bar' }, h('b', { className: 'big' }, title), h('button', { type: 'button', onclick: () => sheet.remove() }, 'Close')), h('p', {}, hintText), body));
      main.append(sheet);
    };
    // by hand: pick the one bank payment, then tick the entries it paid
    const matchSeveral = () => {
      const msg = h('span', { className: 'msg' }), info = h('b');
      const radios = [...open_].sort((a, b) => b.day.localeCompare(a.day)).map(b => ({ b, box: h('input', { type: 'radio', name: 'oneline' }) }));
      const boxes = lapsed.map(p => ({ p, box: h('input', { type: 'checkbox' }) }));
      const line = () => radios.find(x => x.box.checked)?.b, picked = () => boxes.filter(x => x.box.checked).map(x => x.p);
      const total = () => sum(picked().map(p => p.left));
      const tell = () => { info.textContent = `Ticked ${money(total())}` + (line() ? ` of ${money(line().money_out)} · difference ${money(line().money_out - total())}` : ''); };
      const search = h('input', { type: 'search', placeholder: 'Search payee, amount or date', ariaLabel: 'Search bank payments' });
      const labels = radios.map(x => x.el = h('label', { className: 'pick' }, x.box, lineText(x.b)));
      const plain = v => String(v).toLowerCase().replace(/,/g, '');
      const narrow = () => {
        let shownCount = 0;
        for (const x of radios) x.el.style.display = x.box.checked || (plain(search.value).split(/\s+/).every(w => plain(lineText(x.b)).includes(w)) && ++shownCount <= 40) ? '' : 'none';
      };
      search.oninput = narrow; narrow();
      const go = h('button', { type: 'button', className: 'main', onclick: async () => {
        if (!line()) return void (msg.textContent = 'Choose the bank payment.');
        if (picked().length < 2) return void (msg.textContent = 'Tick two or more payments.');
        if (Math.abs(line().money_out - total()) > 0.005) return void (msg.textContent = 'The ticked payments must equal the bank payment.');
        go.disabled = true;
        try { await matchGroup(picked(), [line()]); await reload(); draw(); }
        catch (e) { msg.textContent = e.message; go.disabled = false; }
      } }, 'Match together');
      sheetOf('One bank payment for several', 'Choose the bank payment, then tick what it paid.',
        h('div', { className: 'card', onchange: tell }, h('b', {}, '1. Bank payment'), search, labels),
        h('div', { className: 'card', onchange: tell }, h('b', {}, '2. Lapsed payments'), boxes.map(x => h('label', { className: 'pick' }, x.box, `${nice(x.p.day)} · ${x.p.payee} · ${money(x.p.left)}`))),
        h('div', { className: 'bar' }, go, info, msg));
    };
    const elsewhere = [...new Set(r.lapsed.filter(p => !p.day.startsWith(m) && [...pick.options].some(o => o.value === p.day.slice(0, 7))).map(p => p.day.slice(0, 7)))].sort();
    const matchAll = () => {
      const rows = lapsed.filter(p => suggested.has(p.id)).map(p => ({ p, ...suggested.get(p.id), box: h('input', { type: 'checkbox' }) }));
      for (const x of rows) x.box.checked = x.sure;
      const combos = groups.map(g => ({ g, box: h('input', { type: 'checkbox' }) }));
      const msg = h('span', { className: 'msg' });
      const go = h('button', { type: 'button', className: 'main', onclick: async () => {
        const ticked = rows.filter(x => x.box.checked), ticks = combos.filter(x => x.box.checked);
        if (!ticked.length && !ticks.length) return void (msg.textContent = 'Tick at least one.');
        go.disabled = true;
        try { for (const x of ticked) await write('cd_bank', planChange(x.p)(x.line), x.line.id); for (const x of ticks) await matchGroup(x.g.items, x.g.lines); await reload(); draw(); }
        catch (e) { msg.textContent = e.message + ' Some entries may be matched; reload and check.'; }
      } }, 'Match ticked');
      const sheet = h('div', { className: 'over', role: 'dialog' }, h('div', {},
        h('div', { className: 'bar' }, h('b', { className: 'big' }, 'Suggested matches'), h('button', { type: 'button', onclick: () => sheet.remove() }, 'Close')),
        h('p', {}, 'Sure ones are already ticked. Check each, then match.'),
        rows.map(x => h('label', { className: 'card pick' }, x.box, h('div', {}, h('b', {}, `${x.p.payee} · ${money(x.p.left)} · due ${nice(x.p.day)}`), h('div', {}, `${x.sure ? 'Likely' : 'Possibly'}: ${lineText(x.line)}`)))),
        combos.map(x => h('label', { className: 'card pick' }, x.box, h('div', {}, h('b', {}, x.g.items.length > 1 ? 'Paid together?' : 'Paid in parts?'), h('div', {}, groupText(x.g))))),
        h('div', { className: 'bar' }, go, msg)));
      main.append(sheet);
    };
    // a receipt is matched only against money coming in; sales settlements are not offered
    const coming = planRows.filter(p => p.status === 'Scheduled' && p.kind === 'in'), awaited = books.awaited(coming, bank);
    const incoming = bank.filter(b => +b.money_in && !b.plan_id && !/settlement$|^cash deposit$|^inter-account transfer$/i.test(b.type) && !coming.some(p => lc(b.ref) === keyOf(p)));
    const matchReceipt = p => matcher('', p.left, incoming, b => ({ plan_id: p.id, ...(p.ref ? reref(b, p.ref) : {}) }), false, 'money_in', 'Match with money received');
    const late = cheques.filter(c => chequeStatus(c) === 'Pending' && (c.revised || c.day) <= today());
    const matchCheque = c => c.cheque_no
      ? matcher(`${nice(c.revised || c.day)} · ${c.payee} · no. ${c.cheque_no} · ${money(c.amount)}`, c.amount,
        free.filter(b => !keys.has(lc(b.ref)) && (!invoices.has(lc(b.ref)) || lc(c.bill_refs).includes(lc(b.ref)))), b => ({ type: 'Cheque cleared', ...reref(b, c.cheque_no) }), true)
      : h('p', {}, `${c.payee} ${money(c.amount)}: add a cheque number in Cheques to match it.`);
    // paid: matched or referenced entries, and cleared cheques
    const unpaidNow = books.remaining(sched, bank, p => p.ref || 'P' + p.id);
    const linesFor = p => bank.filter(b => +b.money_out && (b.plan_id ? b.plan_id === p.id : b.type !== 'Cheque cleared' && named(b).includes(keyOf(p))));
    const done = [
      ...sched.filter(p => unpaidNow.get(p) <= 0).map(p => ({ on: linesFor(p).map(b => b.day).sort().at(-1) || p.day, payee: p.payee, amount: +p.amount, how: 'Payment', p })),
      ...bank.filter(b => b.type === 'Cheque cleared' && +b.money_out).map(b => ({ on: b.day, payee: cheques.find(c => c.cheque_no && lc(c.cheque_no) === lc(b.ref))?.payee || b.payee, amount: +b.money_out, how: 'Cheque ' + (b.ref || '') })),
    ].filter(x => x.on.startsWith(m)).sort((a, b) => b.on.localeCompare(a.on));
    const undo = h('div');
    const unmatch = x => {
      const hand = x.p ? bank.filter(b => b.plan_id === x.p.id) : [];
      const joint = x.p ? linesFor(x.p).filter(b => !b.plan_id && marker.test(b.notes || '')) : [];
      if (joint.length) return undo.replaceChildren(h('button', { type: 'button', onclick: async () => {
        try { for (const b of joint) await ungroup(b); for (const b of hand) await write('cd_bank', { plan_id: null }, b.id); await reload(); draw(); }
        catch (e) { undo.textContent = e.message; }
      } }, `Unmatch bank payment of ${money(joint[0].money_out)} (all ${named(joint[0]).length} it paid)`));
      if (!hand.length) return undo.replaceChildren(h('p', {}, 'Paid through its reference. Change it in Bank.'));
      undo.replaceChildren(h('button', { type: 'button', onclick: async () => {
        try { for (const b of hand) await write('cd_bank', { plan_id: null, ...(x.p.ref && b.ref === x.p.ref ? { ref: null } : {}) }, b.id); await reload(); draw(); }
        catch (e) { undo.textContent = e.message; }
      } }, `Unmatch ${x.payee} ${money(x.amount)}`));
    };
    const typed = row?.typed ? row : null;
    const editBalance = () => {
      const [ol, who] = field('Who we owe'), [ml2, much] = field('Total amount', 'number'), [xl, why] = field('Notes');
      setValues([[who, typed.payee], [much, typed.amount], [why, typed.notes]]);
      return h('div', { className: 'over', role: 'dialog' }, h('div', {}, form([h('b', {}, 'Edit typed balance'), h('div', { className: 'grid' }, ol, ml2, xl)], async () => {
        if (!who.value.trim() || !(+much.value > 0)) throw new Error('Enter who and how much.');
        await write('cd_owed', { payee: who.value.trim(), amount: +much.value, notes: why.value || null }, typed.id);
      }, async () => { ok(await sb.from('cd_owed').delete().eq('id', typed.id)); })));
    };
    const byCheque = books.covered(sched, cheques, unpaidNow);
    const entry = p => {
      const receipt = p.kind === 'in', rest = receipt ? awaited.get(p) : unpaidNow.get(p) - (byCheque.get(p) || 0);
      const matched = receipt && bank.some(b => b.plan_id === p.id);
      if (p.status === 'Scheduled' && rest !== 0) return h('div', { className: 'card' }, move({ ...p, left: rest ?? p.amount }),
        byCheque.get(p) ? note(`A cheque covers ${money(byCheque.get(p))} of this invoice, so that part is counted once.`) : [], chip('Edit', () => draw(p)), matched ? chip('Unmatch', () => unmatchReceipt(p)) : []);
      const state = p.status !== 'Scheduled' ? p.status : receipt ? 'Received' : byCheque.get(p) ? 'Covered by cheque, counted once' : 'Paid';
      return h('div', { className: 'card bar' }, `${p.payee} · ${money(p.amount)} · ${state}`, chip('Edit', () => draw(p)), matched ? chip('Unmatch', () => unmatchReceipt(p)) : []);
    };
    const unmatchReceipt = async p => {
      try { for (const b of bank.filter(b => b.plan_id === p.id)) await write('cd_bank', { plan_id: null, ...(p.ref && b.ref === p.ref ? { ref: null } : {}) }, b.id); await reload(); draw(); }
      catch (e) { alert(e.message); }
    };
    const panel = row && !row.typed && h('div', { className: 'over', role: 'dialog' }, h('div', {},
      h('div', { className: 'bar' }, h('b', { className: 'big' }, nice(day)), chip('Close', () => draw())),
      day < today() ? note('This date has passed: an unpaid entry here is listed as lapsed.') : [],
      d.planned.map(entry), d.cheques.map(c => h('div', { className: 'card bar' }, `Cheque: ${c.payee} · ${money(c.amount)}`, chip('Open cheque', () => { tab = 'Cheques'; draw(c); }))), f));
    const total = list => money(sum(list));
    const fact = (label, value, more) => h('div', {}, h('span', {}, label), h('b', {}, value), more ? h('small', {}, more) : '');
    const section = (title, ...body) => h('section', {}, h('h3', {}, title), body);
    const summary = table([['AED', x => x[0]], ['Forecast (plan)', x => amt(r.forecast[x[1]]), 1], ['Actual to date', x => amt(r.actual[x[1]]), 1], ['Projected month-end (live)', x => amt(r.live[x[1]]), 1], ['Variance (live - plan)', x => amt(r.live[x[1]] - r.forecast[x[1]]), 1]], glance);
    summary.querySelectorAll('tbody tr').forEach((tr, i) => { if (['inflows', 'outflows', 'closing'].includes(glance[i][1])) tr.classList.add('sum'); });
    const facts = h('div', { className: 'card facts' },
      fact('Lowest expected balance', amt(low.live), 'on ' + nice(low.day) + (low.live < (+calendarSetup.assumptions?.general.minCash || 0) ? `, below your minimum buffer of ${money(+calendarSetup.assumptions?.general.minCash || 0)}` : '')),
      todayDue ? fact('Planned for today', money(todayDue), 'Counted in the live balance once it is in Bank') : [],
      h('p', {}, 'Not counted in the balance'),
      fact('Overdue payments', total(lapsed.map(p => p.left))),
      fact('Late receipts', total(r.overdue.map(p => p.left))),
      fact('Uncleared cheques dated today or earlier', total(late.map(c => c.amount))));
    const queue = (title, list, body) => list.length ? h('div', { className: 'card moves' }, h('h3', {}, title, h('span', {}, `${list.length} · AED ${total(list.map(x => x.left ?? x.amount))}`)), body) : [];
    const hero = workspaceHero('CASH CALENDAR', monthName(m), 'Plan, move, match, and monitor daily cash without hiding the live bank position or overdue work.', [
      ['Projected close', amt(r.live.closing)], ['Lowest day', nice(low.day)], ['Owed to vendors', money(sum(vendorsOwed.map(v => v.owe)))]
    ]);
    return [hero, h('div', { className: 'month' }, panel || [], typed ? editBalance() : [],
      h('div', { className: 'tools' }, ml, jl, cpl, h('span', { className: 'hint' }, knownMonths.includes(m) ? 'Open any month to review future periods before budget is loaded.' : 'Future month: add budget values in Planning or enter scheduled movements below.'), h('button', { type: 'button', className: 'main', onclick: () => draw(fresh(day)) }, '+ Add payment or receipt')),
      h('div', { className: 'top' }, summary, facts),
      moved?.month === m ? h('div', { className: 'bar', role: 'status' }, h('span', {}, `Moved ${moved.text} from ${nice(moved.from)} to ${nice(moved.to)}.`), chip('Undo', undoMove), chip('Dismiss', () => { moved = null; draw(); })) : [],
      section('Daily balance', h('div', { className: 'bar calendar-toolbar' }, h('p', { className: 'hint' }, 'Live is bank-to-date plus expected movements; forecast is the plan. Weekends are shaded.' + (mouse ? ' Drag an unpaid payment to another day.' : '')), vl), dayTable()),
      h('div', { className: 'pair' },
        section('Who we owe (tap to schedule)',
          vendorsOwed.length ? h('p', { className: 'hint' }, `${vendorsOwed.length} owed · AED ${money(sum(vendorsOwed.map(v => v.owe)))}`) : note('Nothing is owed.'),
          table([['Vendor', v => v.payee], ['Bills', v => v.items.length, 1], ['Owed', v => money(v.owe), 1], ['On cheque', v => show(v.chq), 1], ['Scheduled', v => show(v.set), 1], ['Not scheduled', v => money(v.free), 1]], vendorsOwed,
            v => { if (v.items.length === 1) return schedule(v.items[0]); oweOpen = oweOpen === v.key ? '' : v.key; draw(); }),
          open && open.length > 1 ? [h('div', { className: 'bar' }, h('b', {}, open[0].payee), chip('Close', () => { oweOpen = ''; draw(); })),
            table([['Ref', x => x.ref], ['Due', x => nice(x.due)], ['Owed', x => money(x.owe), 1], ['On cheque', x => show(x.chq), 1], ['Scheduled', x => show(x.set), 1], ['Not scheduled', x => money(x.free), 1]], open, schedule)] : [],
          owed.length ? table([['Typed balance', o => o.payee], ['Total', o => money(o.amount), 1], ['Still owed', o => money(balances.get(o)), 1]], owed, o => draw({ ...o, typed: true, day })) : []),
        section('Paid this month',
          done.length ? table([['Paid on', x => nice(x.on)], ['Payee', x => x.payee], ['Amount', x => money(x.amount), 1], ['How', x => x.how], ['Status', () => 'Paid']], done, unmatch) : note('Nothing paid yet.'), undo)),
      queue('Lapsed payments', lapsed, [h('div', { className: 'bar' },
        lapsed.some(p => suggested.has(p.id)) || groups.length ? h('button', { type: 'button', className: 'main', onclick: matchAll }, `Review ${lapsed.filter(p => suggested.has(p.id)).length + groups.length} suggested`) : [],
        lapsed.length > 1 ? h('button', { type: 'button', onclick: matchSeveral }, 'One bank payment for several') : []), ...lapsed.map(move)]),
      elsewhere.length ? h('div', { className: 'bar' }, h('span', {}, 'Lapsed payments also in:'), elsewhere.map(x => chip(monthName(x), () => { month = x; dayPick = ''; draw(); }))) : [],
      queue('Late receipts', r.overdue, r.overdue.map(move)),
      queue('Cheques not yet cleared', late, late.map(matchCheque)))];
  },
  Sales(row) {
    const importCard = row ? [] : salesImport(), lines = row ? salesLines(row) : [];
    const [dl, day] = field('Date', 'date'), [bl, branch] = field('Branch', '', salesBranches());
    const inputs = setup.channels.map(c => [c.name, ...field(c.name, 'number')]), [nl, notes] = field('Notes');
    const total = h('b'), add = () => { total.textContent = 'Total ' + money(sum(inputs.map(x => x[2].value))); };
    const fill = r => { day.value = r.day; setValues([[branch, r.branch]]); inputs.forEach(x => { x[2].value = r.amounts[x[0]] ?? ''; }); notes.value = r.notes || ''; };
    if (row) fill(row); else {
      // next missing day and branch after the latest entry, never in the future
      const last = sales.at(-1)?.day, done = sales.filter(s => s.day === last).map(s => s.branch), open = salesBranches(), recent = open.filter(b => sales.slice(-40).some(s => s.branch === b)), left = recent.find(b => !done.includes(b));
      const next = last && new Date(Date.parse(last) + 864e5).toISOString().slice(0, 10);
      day.value = !last ? today() : left || next > today() ? last : next;
      branch.value = left && last ? left : recent[0] || open[0] || '';
    }
    const impact = h('p', { className: 'erp-impact' }), preview = h('div');
    const updateImpact = () => {
      impact.textContent = `Sales by channel · branch: ${branch.value || 'Company-wide'} · VAT-inclusive amounts are split into revenue and output VAT. Historical rows remain retained.`;
      const amounts = Object.fromEntries(inputs.filter(x => +x[2].value).map(x => [x[0], +x[2].value]));
      const lines = salesImpactLines([{ amounts, branch: branch.value }]);
      preview.replaceChildren(lines.length ? postingImpactPreview('Sales entry', lines, 'Gross sales are debited to Sales clearing; net revenue and 5% output VAT are credited by channel.') : h('p', { className: 'erp-impact' }, 'Enter a channel amount to see the mapped ERP accounts and before / after balances.'));
    };
    branch.addEventListener('change', updateImpact); inputs.forEach(x => x[2].addEventListener('input', updateImpact)); updateImpact();
    const f = form([h('p', { className: 'erp-transparency' }, 'Posting preview'), impact, preview,
      h('div', { className: 'grid', oninput: () => { add(); updateImpact(); } }, dl, bl, inputs.map(x => x[1])),
      h('details', { className: 'form-details' }, h('summary', {}, 'Notes and source context'), h('div', { className: 'grid' }, nl)), total], async () => {
      const amounts = Object.fromEntries(inputs.filter(x => +x[2].value).map(x => [x[0], +x[2].value]));
      if (!day.value || !branch.value || !Object.keys(amounts).length) throw new Error('Enter a date, a branch and at least one amount.');
      await write('cd_sales', { day: day.value, branch: branch.value, amounts, notes: notes.value || null }, row?.id);
    }, row && (async () => { await voidLegacyEntry('cd_sales', row.id); } ), 'Void');
    day.onchange = branch.onchange = () => { const r = !row && sales.find(s => s.day === day.value && s.branch === branch.value); if (r) draw(r); };
    add();
    const periodSales = sales.filter(s => s.day.startsWith(today().slice(0, 7)));
    const hero = workspaceHero('SALES CONTROL', 'Sales register', 'Enter daily channel totals, review the VAT split, and import POS reports with a visible ERP posting map.', [
      ['This month', money(sum(periodSales.map(gross)))], ['Entries', String(sales.length)], ['Branches', String(salesBranches().length)]
    ]);
    return [hero, ...importCard, f, ...[lines].flat(), ...tickList({ name: 'cd_sales', all: sales, latest: 120, locked: s => !!s.deposit_ref,
      totals: chosen => `Sales ${money(sum(chosen.map(gross)))}. Their imported checks are deleted too.`,
      warning: (chosen, rows) => rows.some(s => s.deposit_ref) ? 'Banked entries cannot be ticked. Void the deposit in Bank first.' : '',
      cols: [['Date', r => nice(r.day)], ['Branch', r => r.branch], ...setup.channels.filter(c => sales.some(s => s.amounts[c.name])).map(c => [c.name, r => r.amounts[c.name] ? money(r.amounts[c.name]) : '', 1]),
      ['Total incl. VAT', r => money(gross(r)), 1], ['VAT 5%', r => money(vatOf(gross(r))), 1], ['Excl. VAT', r => money(exVat(gross(r))), 1], ['Deposit', r => r.deposit_ref || '']],
      voidEntries: true })];
  },
  Deposit(row) {
    const rules = { limit: 5, days: 3, ...setup.deposit_rules }, edit = row?.id ? row : null;
    const other = setup.types.filter(t => t.name !== 'Cash deposit' && t.name !== 'Inter-account transfer' && t.dir !== 'Out' && !/settlement$/i.test(t.name)).map(t => t.name);
    const mine = edit?.ref ? sales.filter(s => s.deposit_ref === edit.ref) : [];
    const age = s => Math.round((Date.parse(today()) - Date.parse(s.day)) / 864e5);
    const [dl, day] = field('Deposit date', 'date'), [al, account] = field('Into account', '', setup.accounts.map(a => a.name));
    const [ml, amount] = field('Amount on the slip', 'number'), [rl, ref] = field('Slip reference'), [nl, notes] = field('Notes');
    const [ol, extra] = field('Of which not cash sales', 'number'), [tl, kind] = field('Type of that money', '', other), [wl, what] = field('What it is (float, payback, salary return)'), [ocl, otherCategory] = accountField('Posting account for other money');
    const [yl, reason] = field('Reason for the difference', '', ['', 'Rounding or coins', 'Counted short', 'Extra cash', 'Float kept or returned', 'Sales from another date', 'Other (write in Notes)']);
    day.value = edit?.day || today();
    if (edit) { setValues([[account, edit.account], [amount, edit.money_in], [ref, edit.ref], [notes, edit.notes], [otherCategory, edit.category === 'CASH' ? '' : edit.category]]); day.disabled = account.disabled = amount.disabled = true; }
    const rows = [...waiting(), ...mine].sort((a, b) => a.day.localeCompare(b.day) || a.branch.localeCompare(b.branch))
      .map(s => { const box = h('input', { type: 'checkbox', checked: mine.includes(s) }); return { s, box, el: h('label', { className: 'pick' }, box, `${nice(s.day)} · ${money(cash(s))}`) }; });
    // filters only hide rows: a ticked entry stays ticked and stays in the total
    const branches = [...new Set(rows.map(x => x.s.branch))];
    const [bl, branch] = field('Branch', '', ['', ...branches]), [fl, from] = field('Sales from', 'date'), [ul, upto] = field('Sales to', 'date');
    const shown = x => (!branch.value || x.s.branch === branch.value) && (!from.value || x.s.day >= from.value) && (!upto.value || x.s.day <= upto.value);
    const cols = branches.map(b => ({ b, el: h('div', {}, h('b', {}, b), rows.filter(x => x.s.branch === b).map(x => x.el)) }));
    const picked = () => rows.filter(x => x.box.checked), ticked = () => sum(picked().map(x => cash(x.s)));
    const forSales = () => Math.round(((+amount.value || 0) - (+extra.value || 0)) * 100) / 100;
    const difference = () => Math.round((forSales() - ticked()) * 100) / 100;
    const info = h('p', { className: 'dep-total', role: 'status' }), more = h('div', { className: 'grid' }, tl, wl, ocl), why = h('div', { className: 'grid' }, yl);
    const reconciliation = h('details', { className: 'form-details' }, h('summary', {}, 'Notes and difference reason'), h('div', { className: 'grid' }, nl), why);
    const calc = () => {
      for (const x of rows) x.el.hidden = !shown(x);
      for (const c of cols) c.el.hidden = !rows.some(x => x.s.branch === c.b && shown(x));
      const d = difference(), over = !!amount.value && forSales() > 0 && Math.abs(d) > rules.limit;
      more.hidden = !(+extra.value > 0); why.hidden = !over;
      reconciliation.open = over;
      info.textContent = `${picked().length} ticked: ${money(ticked())}` + (amount.value ? ` · for sales ${money(forSales())} · difference ${money(d)}` : '');
      info.classList.toggle('msg', over);
    };
    const button = (text, go) => h('button', { type: 'button', onclick: () => { go(); calc(); } }, text);
    const tools = h('div', { className: 'bar' },
      button('Suggest days', () => {
        if (!(forSales() > 0)) return amount.focus();
        const chosen = books.depositDays(rows.filter(shown).map(x => cash(x.s)), forSales(), rules.limit), list = rows.filter(shown);
        rows.forEach(x => { x.box.checked = false; }); chosen.forEach(i => { list[i].box.checked = true; });
      }),
      button('Select all shown', () => rows.filter(shown).forEach(x => { x.box.checked = true; })),
      button('Clear', () => rows.forEach(x => { x.box.checked = false; })));
    const depositPreview = h('div');
    const refreshDepositPreview = () => {
      const slip = +amount.value || 0, rest = Math.max(0, +extra.value || 0), salesAmount = Math.max(0, slip - rest), entries = [];
      if (salesAmount) entries.push({ type: 'Cash deposit', payee: 'Cash sales', money_in: salesAmount, site: '' });
      if (rest) entries.push({ type: kind.value || 'Other receipt', category: otherCategory.value || 'Unclassified', payee: what.value || 'Other money', money_in: rest, site: '' });
      const lines = bankImpactLines(entries, account.value);
      depositPreview.replaceChildren(lines.length ? postingImpactPreview('Deposit posting', lines, 'The full slip debits the selected bank account. Cash sales credit Sales clearing; other money credits the selected posting account.') : h('p', { className: 'erp-impact' }, 'Enter the slip amount to see the mapped ERP accounts and before / after balances.'));
    };
    [account, amount, extra, kind, otherCategory, what].forEach(i => ['input', 'change'].forEach(event => i.addEventListener(event, refreshDepositPreview)));
    refreshDepositPreview();
    const f = form([h('b', {}, edit ? `Link or correct the deposit of ${nice(edit.day)}, ${money(edit.money_in)}` : 'New deposit'),
      h('div', { className: 'grid' }, dl, al, ml, rl, ol), depositPreview, more,
      h('b', {}, 'Which cash sales are in this deposit?'), h('div', { className: 'grid' }, bl, fl, ul), tools,
      rows.length ? h('div', { className: 'dep-cols' }, cols.map(c => c.el)) : h('p', {}, 'No cash sales are waiting to be banked.'), reconciliation, info], async () => {
      const sales_ = forSales(), rest = +extra.value || 0, d = difference();
      if (!(+amount.value > 0)) throw new Error('Enter the amount on the slip.');
      if (sales_ < 0) throw new Error('The other money is more than the slip amount.');
      if (rest > 0 && !what.value.trim()) throw new Error('Say what the other money is.');
      if (rest > 0 && !otherCategory.value) throw new Error('Choose the posting account for the other money.');
      if (!sales_ && picked().length) throw new Error('Clear the ticks: none of this money is cash sales.');
      const over = sales_ > 0 && Math.abs(d) > rules.limit;
      if (over && !reason.value) throw new Error(`The difference is more than ${money(rules.limit)}. Choose a reason.`);
      if (over && reason.value.startsWith('Other') && !notes.value.trim()) throw new Error('Write the reason in Notes.');
      const kept = notes.value.replace(/^Reason: [^.]*\.\s*/, '').trim(), text = [over ? `Reason: ${reason.value}.` : '', kept].filter(Boolean).join(' ') || null;
      const ids = picked().map(x => x.s.id);
      const res = !edit && !rest
        ? await sb.rpc('cd_deposit', { p_day: day.value, p_account: account.value, p_amount: sales_, p_ref: ref.value.trim(), p_notes: text, p_sales: ids })
        : await sb.rpc('cd_deposit_save', { p_bank_id: edit?.id || null, p_day: day.value, p_account: account.value, p_ref: ref.value.trim(), p_sales: ids, p_sales_amount: sales_, p_other: rest, p_other_type: rest ? kind.value : null, p_other_notes: rest ? what.value.trim() : null, p_notes: text });
      if (res.error && /cd_deposit_save/.test(res.error.message)) throw new Error('Run cashdesk-db/app16.sql in Supabase first.');
      ok(res);
      if (rest > 0 && otherCategory.value) {
        const target = edit?.id && !sales_ ? edit.id : ok(await sb.from('cd_bank').select('id').eq('ref', ref.value.trim()).eq('money_in', rest).neq('type', 'Cash deposit').order('id', { ascending: false }).limit(1))[0]?.id;
        if (target) await write('cd_bank', { category: otherCategory.value }, target);
      }
    });
    if (edit) f.lastChild.append(h('button', { type: 'button', onclick: () => draw() }, 'Cancel'));
    f.oninput = f.onchange = () => { calc(); refreshDepositPreview(); }; calc();

    const held = branches.map(b => { const list = waiting().filter(s => s.branch === b); return { b, n: list.length, amount: sum(list.map(cash)), days: Math.max(0, ...list.map(age)) }; }).filter(x => x.n).sort((a, b) => b.days - a.days);
    const uncollected = smartTable({ title: 'Cash not yet banked', file: 'wofl-deposit-cash-not-banked', cols: [['Branch', x => x.b], ['Oldest', x => h('span', { className: x.days > rules.days ? 'neg' : '' }, `${x.days} day${x.days === 1 ? '' : 's'}${x.days > rules.days ? ', late' : ''}`)], ['Entries', x => x.n, 1], ['Cash', x => money(x.amount), 1]],
      rows: held, pick: x => { branch.value = x.b; calc(); }, className: 'deposit-register' });
    const history = bank.filter(b => b.type === 'Cash deposit').map(b => {
      const linked = b.ref ? sales.filter(s => s.deposit_ref === b.ref) : [];
      const other = b.ref ? bank.find(x => x.id !== b.id && x.ref === b.ref && x.type !== 'Cash deposit') : null;
      return { b, n: linked.length, d: Math.round((b.money_in - sum(linked.map(cash))) * 100) / 100, other };
    }).reverse();
    const list = (title, items) => items.length ? [h('h3', {}, title), smartTable({ title, file: `wofl-${title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`, cols: [['Date', x => nice(x.b.day)], ['Slip', x => x.b.ref || 'None'], ['Banked', x => money(x.b.money_in), 1],
      ['Other money', x => x.other ? `${x.other.type} · ${money(x.other.money_in)}` : '—'], ['Posting account', x => x.other?.category || 'Not classified'],
      ['Over / short', x => x.n ? h('span', { className: Math.abs(x.d) > rules.limit ? 'neg' : '' }, money(x.d)) : 'Not linked', 1], ['Reason', x => x.b.notes],
      ['', x => x.other ? h('button', { type: 'button', onclick: e => { e.stopPropagation(); tab = 'Bank'; draw(x.other); } }, 'Classify other money') : '']], rows: items, pick: x => draw(x.b), className: 'deposit-register' })] : [];
    const [ll, limit] = field('Ask for a reason above (AED)', 'number'), [gl, late] = field('Cash is late after (days)', 'number');
    limit.value = rules.limit; late.value = rules.days;
    const hero = workspaceHero('CASH CONTROL', 'Deposits', 'Match cash sales to bank slips, classify other money, and keep every unmatched deposit visible for follow-up.', [
      ['Waiting', money(sum(waiting().map(cash)))], ['Rows waiting', String(waiting().length)], ['Matched slips', String(history.filter(x => x.n && Math.abs(x.d) <= 0.005).length)]
    ]);
    return [hero, h('div', { className: 'dep' }, f, h('div', {},
      h('h3', {}, 'Cash not yet banked: AED ' + money(sum(waiting().map(cash)))), held.length ? uncollected : h('p', {}, 'All cash sales are banked.'),
      list('Deposits not linked to sales (tap to link)', history.filter(x => !x.n)),
      list('Deposits that do not match their sales (tap to correct)', history.filter(x => x.n && Math.abs(x.d) > 0.005)),
      list('Matched deposits', history.filter(x => x.n && Math.abs(x.d) <= 0.005)),
      panel('deposit rules', 'Deposit rules', form(h('div', { className: 'grid' }, ll, gl), () => saveSetup('deposit_rules', { limit: +limit.value || 0, days: Math.round(+late.value || 0) })))))];
  },
  Bank(row) {
    const [dl, day] = field('Date', 'date'), [al, account] = field('Account', '', setup.accounts.map(a => a.name));
    const [tl, type] = field('Type', '', setup.types.map(t => t.name)), [ml, amount] = field('Amount', 'number');
    const [wl, way] = field('Direction', '', ['In', 'Out']), [cl, category] = accountField('Channel / account');
    const [sl, site] = field('Site', '', ['', ...active(setup.sites)]), [pl, payee] = field('Payee'), names = h('datalist', { id: 'payees' }, (suppliers || []).map(s => new Option(s.name))), [rl, ref] = field('Invoice / cheque / ref');
    const [bl, stmt] = field('Bank statement date', 'date'), [nl, notes] = field('Notes');
    payee.setAttribute('list', 'payees');
    const direction = () => { const d = setup.types.find(t => t.name === type.value)?.dir; way.disabled = d !== 'Either'; if (way.disabled) way.value = d; };
    if (row) {
      for (const [i, v] of [[day, row.day], [account, row.account], [type, row.type], [category, row.category], [site, row.site], [payee, row.payee], [ref, row.ref], [stmt, row.stmt_date], [notes, row.notes]]) {
        if (v && i.options && ![...i.options].some(o => o.value === v)) i.add(new Option(v, v));
        i.value = v || '';
      }
      amount.value = row.money_in || row.money_out;
    } else day.value = today();
    direction(); if (row && way.disabled === false) way.value = row.money_in ? 'In' : 'Out';
    const preview = h('div');
    const refreshPreview = () => {
      const value = +amount.value || 0, entry = { type: type.value, category: category.value, site: site.value, payee: payee.value, money_in: way.value === 'In' ? value : 0, money_out: way.value === 'Out' ? value : 0 };
      const lines = value > 0 ? bankImpactLines([entry], account.value) : [];
      preview.replaceChildren(lines.length ? postingImpactPreview('Banking entry', lines, 'Incoming money debits the selected bank account; outgoing money credits it. The counter-account is resolved from Type / Channel and branch.') : h('p', { className: 'erp-impact' }, 'Enter an amount to see the mapped ERP accounts and before / after balances.'));
    };
    type.onchange = () => { direction(); refreshPreview(); };
    [account, type, amount, way, category, site, payee].forEach(i => ['input', 'change'].forEach(event => i.addEventListener(event, refreshPreview)));
    refreshPreview();
    const f = form([h('div', {}, h('p', { className: 'erp-transparency' }, 'Posting preview'), impactHint(category, site, way), preview,
      h('div', { className: 'grid' }, dl, al, tl, wl, ml, cl, sl, pl),
      h('details', { className: 'form-details' }, h('summary', {}, 'Reference, statement date and notes'), h('div', { className: 'grid' }, rl, bl, nl, names)))], async () => {
      if (!day.value || !(+amount.value > 0)) throw new Error('Enter a date and an amount.');
      await write('cd_bank', { day: day.value, account: account.value, type: type.value, category: category.value || null, site: site.value || null, payee: payee.value || null,
        money_in: way.value === 'In' ? +amount.value : null, money_out: way.value === 'Out' ? +amount.value : null, stmt_date: stmt.value || null, ref: ref.value || null, notes: notes.value || null }, row?.id);
    }, row?.id && (async () => { await voidLegacyEntry('cd_bank', row.id); }), 'Void');
    const run = Object.fromEntries(setup.accounts.map(a => [a.name, +a.opening])), after = new Map();
    for (const b of bank) after.set(b.id, run[b.account] = (run[b.account] || 0) + (+b.money_in || 0) - (+b.money_out || 0));
    const periodBank = bank.filter(b => b.day.startsWith(today().slice(0, 7)));
    const hero = workspaceHero('BANKING CONTROL', 'Banking register', 'Capture, import, reconcile, and attach documents to every bank movement without losing the account or posting context.', [
      ['This month in', money(sum(periodBank.map(b => b.money_in)))], ['This month out', money(sum(periodBank.map(b => b.money_out)))], ['Unreconciled', String(bank.filter(b => !b.stmt_date).length)]
    ]);
    return [hero, ...(row ? [] : [...statementImport(), pasteBank()]), f, ...tickList({ name: 'cd_bank', all: bank, latest: 200,
      totals: chosen => `In ${money(sum(chosen.map(r => r.money_in)))} · Out ${money(sum(chosen.map(r => r.money_out)))}`,
      warning: chosen => chosen.some(r => r.type === 'Cash deposit') ? 'Voiding a cash deposit releases its sales back to "not banked".' : '',
      cols: [['Date', r => nice(r.day)], ['Account', r => r.account], ['Type', r => r.type], ['Channel', r => r.category], ['In', r => r.money_in && money(r.money_in), 1],
        ['Out', r => r.money_out && money(r.money_out), 1], ['Balance', r => money(after.get(r.id)), 1], ['Payee / notes', r => r.payee || r.notes]],
      rowActions: r => h('button', { type: 'button', onclick: e => { e.stopPropagation(); openErpAttachments('public', 'cd_bank', r.id, `Documents · ${nice(r.day)} · ${r.payee || r.category || r.type}`, { drive: true, supplier: r.payee || r.category || r.account || 'Unassigned supplier', day: r.day }); } }, 'Documents'),
      voidEntries: true })];
  },
  Cheques(row) {
    const [dl, day] = field('Cheque date', 'date'), [no, num] = field('Cheque no.'), [pl, payee] = field('Payee'), [al, amount] = field('Amount', 'number');
    const [bl, account] = field('Bank', '', setup.accounts.map(a => a.name)), [sl, site] = field('Site', '', ['', ...active(setup.sites)]), [cl, category] = accountField('Account (chart of accounts)');
    const [tl, status] = field('Status', '', ['Pending', 'Returned', 'Cancelled']), [rl, revised] = field('New date (if postponed)', 'date'), [nl, notes] = field('Notes');
    const [kl, kind] = field('Cheque for', '', ['', 'Rent', 'Security Deposit']), [fl, from] = field('Service from', 'date'), [ul, upto] = field('Service to', 'date'), [il, invs] = field('Invoices it pays (comma separated)');
    if (row) setValues([[kind, row.lease_type], [from, row.expense_from], [upto, row.expense_to], [invs, row.bill_refs]]);
    if (row) setValues([[day, row.day], [num, row.cheque_no], [payee, row.payee], [amount, row.amount], [account, row.account], [site, row.site], [category, row.category], [status, row.status], [revised, row.revised], [notes, row.notes]]);
    else day.value = today();
    const f = form([h('div', { className: 'grid' }, dl, no, pl, al, bl, sl, cl, tl, rl),
      h('details', { className: 'form-details' }, h('summary', {}, 'Service period, invoice links and notes'), h('div', { className: 'grid' }, kl, fl, ul, il, nl))], async () => {
      if (!day.value || !payee.value.trim() || !(+amount.value > 0)) throw new Error('Enter date, payee and amount.');
      if (!from.value !== !upto.value || upto.value < from.value) throw new Error('Enter both service dates, in order.');
      const missing = invs.value.split(',').map(x => x.trim()).filter(x => x && !bills.some(b => b.invoice_no.toLowerCase() === x.toLowerCase()));
      if (missing.length) throw new Error('Unknown invoice: ' + missing.join(', '));
      await write('cd_cheques', { lease_type: kind.value || null, expense_from: from.value || null, expense_to: upto.value || null, bill_refs: invs.value.trim() || null, day: day.value, cheque_no: num.value.trim() || null, payee: payee.value.trim(), amount: +amount.value, account: account.value, site: site.value || null,
        category: category.value || null, status: status.value, revised: revised.value || null, notes: notes.value || null }, row?.id);
    }, row && (async () => { await voidLegacyEntry('cd_cheques', row.id); }), 'Void');
    if (row && chequeStatus(row) === 'Pending') f.lastChild.append(row.cheque_no ? h('button', { type: 'button', onclick: () => { tab = 'Bank'; draw({ day: today(), account: row.account, type: 'Cheque cleared',
      category: row.category, site: row.site, payee: row.payee, ref: row.cheque_no, money_out: row.amount }); } }, 'Record as cleared') : h('span', {}, 'Save a cheque no. to record clearing'));
    const list = [...cheques].sort((a, b) => (chequeStatus(a) !== 'Pending') - (chequeStatus(b) !== 'Pending') || (a.revised || a.day).localeCompare(b.revised || b.day));
    const pending = list.filter(c => chequeStatus(c) === 'Pending'), dueSoon = pending.filter(c => (c.revised || c.day) <= later(30));
    const hero = workspaceHero('PAYMENTS CONTROL', 'Cheques', 'Track issued cheques, service periods, linked invoices, clearing, and supporting documents in one auditable register.', [
      ['Pending value', money(sum(pending.map(c => c.amount)))], ['Due in 30 days', money(sum(dueSoon.map(c => c.amount)))], ['Register rows', String(list.length)]
    ]);
    return [hero, f, smartTable({ title: 'Cheques', file: 'wofl-cheques', cols: [['Payee', r => r.payee], ['No.', r => r.cheque_no], ['Due', r => nice(r.revised || r.day)], ['Amount', r => money(r.amount), 1], ['Status', chequeStatus], ['', r => h('button', { type: 'button', onclick: e => { e.stopPropagation(); openErpAttachments('public', 'cd_cheques', r.id, `Documents · cheque ${r.cheque_no || r.id}`, { drive: true, supplier: r.payee || 'Unassigned supplier', day: r.revised || r.day }); } }, 'Documents')]], rows: list, pick: draw, className: 'cheque-register' })];
  },
  Vendors(row) {
    const bill = row?.invoice_no !== undefined ? row : null;
    if (bill) row = null;
    else if (row) openVendor = row.id ? row.name : '';
    if (!row && openVendor) row = suppliers.find(s => s.name === openVendor);
    const [nl, name] = field('Vendor name'), [yl, type] = field('Pays by', '', ['Credit', 'Cash']), [cl, category] = accountField('Account (chart of accounts)');
    const [tl, terms] = field('Payment days', 'number'), [ll, limit] = field('Credit limit', 'number'), [rl, trn] = field('TRN (15 digits)'), [vl, vat] = field('VAT', '', ['Registered', 'Not registered']);
    const [pl, contact] = field('Contact person'), [hl, phone] = field('Phone', 'tel'), [al, address] = field('Address'), [sl, state] = field('Status', '', ['Active', 'Archived']);
    const free = (petty || []).filter(v => !suppliers.some(s => s.id !== row?.id && linked(s) === v));
    const [ml, match] = field('Petty Cash record', '', ['', ...free.map(v => v.name)]);
    const fill = v => { if (!v) return; trn.value ||= v.vendor_trn || ''; contact.value ||= v.contact_name || ''; phone.value ||= v.phone || ''; address.value ||= v.address || ''; if (v.not_vat) vat.value = 'Not registered'; };
    let note2 = '';
    if (row) {
      setValues([[name, row.name], [type, row.pay_type], [category, row.category], [terms, row.terms_days], [limit, row.credit_limit], [trn, row.trn], [vat, row.not_vat ? 'Not registered' : 'Registered'], [contact, row.contact_name], [phone, row.phone], [address, row.address], [state, row.active === false ? 'Archived' : 'Active']]);
      name.readOnly = !!row.id;
      const v = linked(row); if (v) { match.value = v.name; fill(v); }
      if (row.id && v && !row.single && differs(row, v).length) note2 = h('p', { className: 'msg' }, 'Petty Cash differs. ' + differs(row, v).map(k => `${k.replace('_', ' ')}: ${details(v)[k] ?? 'empty'}`).join(', ') + '. Correct the form, then save.');
    }
    match.onchange = () => fill(free.find(v => v.name === match.value));
    const f = form(h('div', { className: 'grid' }, nl, yl, cl, tl, ll, rl, vl, pl, hl, al, sl, ml), async () => {
      const n = name.value.trim(), notVat = vat.value === 'Not registered', cash = type.value === 'Cash';
      if (!n) throw new Error('Enter the vendor name.');
      if (!category.value) throw new Error('Choose the account from the chart of accounts.');
      if (!row?.id && suppliers.some(s => same(s.name, n))) throw new Error('This vendor already exists.');
      if (!petty) throw new Error('Sign in on the Admin page first. Vendor details are kept in Petty Cash.');
      if (!notVat && !trn.value.trim()) throw new Error('Enter the TRN, or choose Not registered.');
      const v = free.find(x => x.name === match.value);
      const rec = { name: n, pay_type: type.value, category: category.value || null, terms_days: Math.round(+terms.value || 0), credit_limit: limit.value ? +limit.value : null,
        trn: notVat ? null : trn.value.trim() || null, not_vat: notVat, contact_name: contact.value.trim() || null, phone: phone.value.trim() || null, address: address.value.trim() || null,
        active: state.value === 'Active', petty_id: v?.id || row?.petty_id || null };
      rec.petty_id = await send(rec, v);
      await write('cd_suppliers', { ...rec, single: true }, row?.id);
    }, row?.id && (async () => {
      if (linked(row)) throw new Error('This vendor is linked to Petty Cash. Set its status to Archived instead.');
      ok(await sb.from('cd_suppliers').delete().eq('id', row.id));
    }));
    const note = petty ? [] : [h('p', { className: 'msg' }, 'Sign in on the Admin page to send vendors to Petty Cash.')];
    if (row) {
      const back = h('button', { type: 'button', onclick: () => { openVendor = ''; mode = ''; billType = ''; draw(); } }, 'All vendors');
      if (!row.id) return [back, h('h3', {}, `${row.name}: save to add bills`), f, ...note];
      const erpBills = (erpProcurement.bills || []).filter(x => String(x.vendor_id) === String(row.id));
      const erpOrders = (erpProcurement.orders || []).filter(x => String(x.vendor_id) === String(row.id));
      const creditCount = (credits || []).filter(x => x.supplier === row.name).length;
      const legacyOutstanding = sum(bills.filter(x => x.supplier === row.name).map(owing));
      const erpOutstanding = sum(erpBills.map(b => +(erpProcurement.paymentStatus || []).find(x => x.vendor_bill_id === b.id)?.outstanding_amount ?? b.total_amount));
      const summary = h('div', { className: 'vendor-summary' },
        h('div', { className: 'vendor-stat' }, h('span', {}, 'ERP purchase orders'), h('strong', {}, String(erpOrders.length))),
        h('div', { className: 'vendor-stat' }, h('span', {}, 'ERP bills'), h('strong', {}, String(erpBills.length))),
        h('div', { className: 'vendor-stat' }, h('span', {}, 'ERP outstanding'), h('strong', {}, money(erpOutstanding))),
        h('div', { className: 'vendor-stat' }, h('span', {}, 'Historical balance'), h('strong', {}, money(legacyOutstanding))),
        h('div', { className: 'vendor-stat' }, h('span', {}, 'Credit notes'), h('strong', {}, String(creditCount))));
      const actionPanel = h('details', { className: 'card vendor-panel', open: !!mode }, h('summary', {}, mode ? `Vendor actions · ${mode}` : 'Vendor actions'), ...actions());
      const legacyBillsPanel = h('details', { className: 'card vendor-panel' }, h('summary', {}, `Historical bills · ${bills.filter(x => x.supplier === row.name).length}`), ...vendorBills(row, bill));
      const detailsPanel = h('details', { className: 'card vendor-panel' }, h('summary', {}, 'Vendor details'), note2, f);
      const statementPanel = h('details', { className: 'card vendor-panel' }, h('summary', {}, 'Account statement'), ...statement(row));
      const pettyPanel = h('details', { className: 'card vendor-panel' }, h('summary', {}, 'Petty Cash purchases'), pettyPurchases(row));
      return [back, h('h3', {}, row.name), summary, ...note, actionPanel, ...(mode ? [] : [...vendorErpHistory(row), legacyBillsPanel, detailsPanel, statementPanel, pettyPanel, mergeBox(row)])];
    }
    const extra = (petty || []).filter(v => !suppliers.some(s => linked(s) === v))
      .map(v => ({ name: v.name, ...details(v), petty_id: v.id, terms_days: 0 }));
    const erpPaymentStatus = new Map((erpProcurement.paymentStatus || []).map(x => [x.vendor_bill_id, x]));
    const rows = [...suppliers, ...extra].map(s => {
      const own = bills.filter(b => b.supplier === s.name), billed = sum(own.filter(b => b.day <= today()).map(b => b.amount)), p = s.id ? paidTo(s.name) : 0;
      const erpOwn = (erpProcurement.bills || []).filter(b => String(b.vendor_id) === String(s.id)), erpDue = sum(erpOwn.map(b => +(erpPaymentStatus.get(b.id)?.outstanding_amount ?? b.total_amount)));
      return { ...s, billed, p, balance: billed - p, late: own.filter(b => billStatus(b) === 'OVERDUE').length, openBills: own.filter(b => owing(b) > 0).length, erpOrders: (erpProcurement.orders || []).filter(o => String(o.vendor_id) === String(s.id)).length, erpBills: erpOwn.length, erpDue };
    }).sort((a, b) => b.balance - a.balance || a.name.localeCompare(b.name));
    const visible = rows.filter(r => vendorScope === 'All' || (vendorScope === 'Active' ? r.active !== false : r.active === false));
    const [ql, query] = field('Search vendors'); query.type = 'search'; query.value = vendorQuery;
    const [showLabel, scope] = field('Show', '', ['Active', 'All', 'Archived']); scope.value = vendorScope;
    const filtered = visible.filter(r => !vendorQuery || `${r.name} ${r.category || ''}`.toLowerCase().includes(vendorQuery));
    const vendorAction = r => h('div', { className: 'row-actions' },
      h('button', { type: 'button', onclick: e => { e.stopPropagation(); const { billed, p, balance, late, openBills, erpOrders, erpBills, erpDue, ...v } = r; draw(v); } }, 'Edit details'),
      h('button', { type: 'button', onclick: e => { e.stopPropagation(); if (!r.id) return; tab = 'Procurement'; procVendorId = String(r.id); mode = ''; draw(); } }, 'Workspace'),
      r.id ? h('button', { type: 'button', onclick: async e => {
        e.stopPropagation();
        const hasHistory = linked(r) || bills.some(b => b.supplier === r.name) || (erpProcurement.bills || []).some(b => String(b.vendor_id) === String(r.id));
        if (hasHistory) return alert('This vendor has linked history. Open Edit details and set Status to Archived so the audit trail stays intact.');
        if (!confirm(`Delete vendor ${r.name}?`)) return;
        try { ok(await sb.from('cd_suppliers').delete().eq('id', r.id)); await reload(); draw(); } catch (err) { alert(err.message || String(err)); }
      } }, 'Delete') : '');
    const rowTable = table([
      ['Vendor', r => h('div', {}, h('b', {}, r.name), h('small', { className: 'vendor-row-meta' }, r.active === false ? 'Archived' : 'Active'))],
      ['Account', r => !r.category ? 'NOT LINKED' : accountName(r.category) + (setup.categories.includes(r.category) ? '' : ' (deleted)')],
      ['ERP due', r => money(r.erpDue), 1],
      ['Open bills', r => r.openBills ? `${r.openBills}${r.late ? ` · ${r.late} overdue` : ''}` : '—'],
      ['Billed', r => money(r.billed), 1], ['Paid', r => money(r.p), 1], ['Historical balance', r => money(r.balance), 1],
      ['ERP activity', r => `${r.erpOrders} PO · ${r.erpBills} bills`], ['', vendorAction]
    ], filtered, r => { const { billed, p, balance, late, openBills, erpOrders, erpBills, erpDue, ...v } = r; draw(v); });
    const hero = h('section', { className: 'erp-hero vendor-hero' }, h('div', {}, h('span', { className: 'eyebrow' }, 'Payables workspace'), h('h2', {}, 'Vendors & bills'), h('p', {}, 'Search vendors, review purchase activity, and open the complete bill-to-payment trail from one place.')), h('div', { className: 'erp-hero-stat' }, h('b', {}, `${rows.length}`), h('span', {}, 'vendors')));
    query.oninput = () => { vendorQuery = query.value.trim().toLowerCase(); rowTable.querySelectorAll('tbody tr').forEach(tr => { tr.hidden = !!vendorQuery && !tr.textContent.toLowerCase().includes(vendorQuery); }); };
    scope.onchange = () => { vendorScope = scope.value; draw(); };
    const listTools = h('div', { className: 'card vendor-list-tools' }, ql, showLabel, h('span', { className: 'msg' }, `${filtered.length} ${filtered.length === 1 ? 'vendor' : 'vendors'} shown`));
    const actionPanel = h('details', { className: 'card vendor-panel', open: !!mode }, h('summary', {}, mode ? `Vendor actions · ${mode}` : 'Vendor actions'), ...actions());
    const addPanel = h('details', { className: 'card vendor-panel' }, h('summary', {}, 'Create vendor / maintain contact, TRN and terms'), h('p', { className: 'msg' }, 'Use Edit details on any vendor to update contact person, phone, address, TRN, VAT status, credit terms, limit, posting account or archive status. Delete is available in the edit form when the vendor has no linked history; linked vendors are archived to preserve the audit trail.'), f);
    return [hero, listTools, actionPanel, addPanel, ...note, rowTable];
  },
  Aggregators(row) {
    const inMonth = d => !month || d.startsWith(month);
    // one line per sales day, branch and channel (cash is handled by Deposit)
    const lines = sales.flatMap(s => Object.entries(s.amounts).filter(([c, v]) => v && c.toUpperCase() !== 'CASH').map(([channel, booked]) =>
      ({ day: s.day, branch: s.branch, channel, booked, st: statements.find(x => x.day === s.day && x.branch === s.branch && x.channel === channel) })));
    for (const st of statements) if (!lines.some(l => l.st === st)) lines.push({ day: st.day, branch: st.branch, channel: st.channel, booked: 0, st });
    lines.sort((a, b) => a.day.localeCompare(b.day));
    const rate = c => +setup.channels.find(x => x.name === c)?.rate || 0;
    const diff = st => +st.commission - st.gross * rate(st.channel);
    const channels = setup.channels.map(c => c.name).filter(c => lines.some(l => l.channel === c));
    const summary = channels.map(c => {
      const l = lines.filter(x => x.channel === c && inMonth(x.day)), st = l.filter(x => x.st).map(x => x.st);
      const net = sum(st.map(x => x.gross - x.commission - x.other));
      // settlements are not tied to sales days, so "still owed" is only meaningful for all months
      const received = sum(bank.filter(b => String(b.category).toLowerCase() === c.toLowerCase() && /^(aggregator|card) settlement$/i.test(b.type) && inMonth(b.day)).map(b => b.money_in));
      return { c, booked: sum(l.map(x => x.booked)), waiting: l.filter(x => !x.st).length, charged: sum(st.map(x => +x.commission + +x.other)), diff: sum(st.map(diff)), net, received };
    });
    const [ml, m] = monthField('Select month', [...new Set([...lines.map(l => l.day.slice(0, 7)), ...bank.map(b => b.day.slice(0, 7)), ...(month ? [month] : [])])].sort(), true), [cl, pick] = field('Aggregator', '', ['', ...channels]);
    m.value = month; pick.value = channelPick;
    m.onchange = () => { month = m.value; draw(); };
    pick.onchange = () => { channelPick = pick.value; draw(); };
    const waitingLines = lines.filter(l => inMonth(l.day) && !l.st).length;
    const hero = workspaceHero('SETTLEMENT CONTROL', 'Aggregator settlements', 'Compare booked channel sales with statements, commissions, payouts, and variances before posting receipts.', [
      ['Channels', String(summary.length)], ['Waiting lines', String(waitingLines)], ['Net statements', money(sum(summary.map(x => x.net)))]
    ]);
    const out = [hero, ...talabatImport()];
    if (row) {
      const x = row.st || { gross: row.booked, commission: (row.booked * rate(row.channel)).toFixed(2), other: 0 };
      const [gl, g] = field('Gross on statement', 'number'), [kl, k] = field('Commission charged', 'number'), [ol, o] = field('Other deductions'), [rl, ref] = field('Payout ref'), [nl, notes] = field('Notes');
      o.inputMode = 'decimal';
      setValues([[g, x.gross], [k, row.st ? x.commission : ''], [o, x.other], [ref, x.payout_ref], [notes, x.notes]]);
      k.placeholder = 'Agreed: ' + money(row.booked * rate(row.channel));
      out.push(form([h('b', {}, `${row.channel} · ${row.branch} · ${nice(row.day)} · booked ${money(row.booked)}`), h('div', { className: 'grid' }, gl, kl, ol, rl, nl)], async () => {
        if (g.value === '' || k.value === '') throw new Error('Enter the statement gross and the commission charged.');
        if (Number.isNaN(Number(o.value || 0))) throw new Error('Other deductions: type a number.');
        await write('cd_statements', { day: row.day, branch: row.branch, channel: row.channel, gross: +g.value, commission: +k.value, other: +o.value || 0, payout_ref: ref.value || null, notes: notes.value || null }, row.st?.id);
      }, row.st && (async () => { ok(await sb.from('cd_statements').delete().eq('id', row.st.id)); })));
    }
    out.push(h('div', { className: 'card grid' }, ml, cl));
    out.push(smartTable({ title: 'Settlement summary', file: 'wofl-settlement-summary', cols: [['Aggregator', r => r.c], ['Booked', r => money(r.booked), 1], ['Days waiting', r => r.waiting, 1], ['Charged', r => money(r.charged), 1], ['Over / under', r => money(r.diff), 1],
      ['Net per statements', r => money(r.net), 1], ['Received', r => money(r.received), 1], ...(month ? [] : [['Still owed', r => money(r.net - r.received), 1]])], rows: summary, pick: r => { channelPick = r.c; draw(); }, className: 'settlement-summary' }));
    const gaps = statements.filter(x => inMonth(x.day) && (!channelPick || x.channel === channelPick)).flatMap(x => (x.variances || []).map(v => ({ ...v, day: x.day, branch: x.branch }))).sort((a, b) => a.day.localeCompare(b.day));
    if (gaps.length) out.push(h('h3', {}, `Variance report: ${money(sum(gaps.map(v => v.talabat - v.pos)))} (aggregator less POS)`),
      smartTable({ title: 'Settlement variances', file: 'wofl-settlement-variances', cols: [['Date', v => nice(v.day)], ['Time', v => v.time], ['Branch', v => v.branch], ['Reason', v => v.reason], ['Transaction / order', v => v.ref], ['POS', v => money(v.pos), 1], ['Aggregator', v => money(v.talabat), 1], ['Difference', v => money(v.talabat - v.pos), 1]], rows: gaps, className: 'settlement-variances' }));
    if (channelPick) out.push(smartTable({ title: `${channelPick} settlement detail`, file: `wofl-settlement-${channelPick.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`, cols: [['Date', r => nice(r.day)], ['Branch', r => r.branch], ['Booked', r => money(r.booked), 1], ['Statement', r => r.st ? money(r.st.gross) : '', 1],
      ['Over / under', r => r.st ? money(diff(r.st)) : '', 1], ['Status', r => !r.st ? 'Waiting' : Math.abs(r.st.gross - r.booked) > 0.01 ? 'SALES DIFFER' : diff(r.st) > (setup.assumptions?.general.commTol ?? 0.5) ? 'OVERCHARGED' : 'OK']],
      rows: lines.filter(l => l.channel === channelPick && inMonth(l.day)).reverse(), className: 'settlement-detail' }));
    out.push(...settlementAllocationPanel());
    return out;
  },
  // User-facing module name; Aggregators remains as a compatibility alias for
  // old links and saved sessions.
  Settlements(row) { return screens.Aggregators(row); },
  'Bank check'() {
    checkAccount ||= setup.accounts[0].name;
    const [al, account] = field('Account', '', setup.accounts.map(a => a.name)), [dl, date] = field('Statement date', 'date'), [bl, closing] = field('Statement closing balance');
    account.value = checkAccount; date.value = today(); closing.inputMode = 'decimal';
    account.onchange = () => { checkAccount = account.value; draw(); };
    const mine = bank.filter(b => b.account === checkAccount), value = b => (+b.money_in || 0) - (+b.money_out || 0);
    const start = +setup.accounts.find(a => a.name === checkAccount).opening + sum(mine.filter(b => b.stmt_date && b.stmt_date <= date.value).map(value));
    const rows = mine.filter(b => !b.stmt_date).map(b => ({ b, box: h('input', { type: 'checkbox' }) })), info = h('p', { className: 'big' }), list = h('div');
    const calc = () => {
      const cleared = start + sum(rows.filter(x => x.box.checked).map(x => value(x.b)));
      info.textContent = `Ticked balance ${money(cleared)}` + (closing.value ? ` · difference ${money(Number(closing.value.replace(/,/g, '')) - cleared)}` : '');
    };
    const show = () => list.replaceChildren(...rows.filter(x => x.b.day <= date.value).map(x => h('label', { className: 'pick' }, x.box,
      `${nice(x.b.day)} · ${value(x.b) > 0 ? '+' : ''}${money(value(x.b))} · ${x.b.payee || x.b.category || x.b.type}${x.b.ref ? ' · ' + x.b.ref : ''}`)));
    const f = form([h('div', { className: 'grid' }, al, dl, bl), info, h('b', {}, 'Tick what appears on the bank statement'), list], async () => {
      const ids = rows.filter(x => x.box.checked && x.b.day <= date.value).map(x => x.b.id);
      if (!ids.length) throw new Error('Tick at least one entry.');
      const ticked = start + sum(rows.filter(x => ids.includes(x.b.id)).map(x => value(x.b)));
      if (!closing.value || !(Math.abs(Number(closing.value.replace(/,/g, '')) - ticked) < 0.005)) throw new Error('Not saved: enter the closing balance and clear the difference first.');
      ok(await sb.from('cd_bank').update({ stmt_date: date.value }).in('id', ids));
    });
    date.onchange = () => { rows.forEach(x => { if (x.b.day > date.value) x.box.checked = false; }); show(); calc(); };
    f.oninput = calc; show(); calc();
    return [f];
  },
  Accounts(row) {
    const data = bookData();
    const first = (setup.opening?.start || '2026-10-01').slice(0, 7), months = [];
    for (let d = new Date(first + '-15T00:00:00Z'); d.toISOString().slice(0, 7) <= today().slice(0, 7); d.setUTCMonth(d.getUTCMonth() + 1)) months.push(d.toISOString().slice(0, 7));
    const end = m => { const e = new Date(Date.UTC(+m.slice(0, 4), +m.slice(5), 0)).toISOString().slice(0, 10); return e > today() ? today() : e; };
    const at = months.map(m => books(data, end(m))), zero = books(data, '1900-01-01');
    const [vl, view] = field('Report', '', ['Profit and loss', 'Balance sheet', 'Cash flow', ...(tracking() ? ['By branch'] : []), 'Chart of accounts', 'ERP account setup']);
    if (report === 'By branch' && !tracking()) report = 'Profit and loss';
    view.value = report; view.onchange = () => { report = view.value; draw(); };
        // flows: each month is this month-end less the one before (the first month also takes anything earlier)
    const flow = (label, get) => [label, ...at.map((t, i) => get(t) - get(i ? at[i - 1] : zero)), get(at.at(-1)) - get(zero)];
    const level = (label, get) => [label, ...at.map(get)];
    const grid = (rows, total) => table([['AED', r => r[0]], ...months.map((m, i) => [monthName(m), r => money(r[i + 1]), 1]), ...(total ? [['Total', r => money(r[months.length + 1]), 1]] : [])], rows);
    const migrationPending = (erpMigration.summary || []).reduce((n, r) => n + (+r.pending || 0), 0), migrationExceptions = (erpMigration.summary || []).reduce((n, r) => n + (+r.exceptions || 0), 0);
    const ledgerCard = erpLedger.loaded
      ? h('div', { className: 'card ledger-status' }, h('div', {}, h('b', {}, 'Double-entry ledger'), h('p', {}, `${erpLedger.accounts.length} mapped accounts · ${erpLedger.periods.filter(p => p.status === 'open').length} open period(s). ${migrationPending || migrationExceptions ? 'Historical reconciliation still needs attention.' : 'Historical Cash Desk transactions are posted and new entries use ERP workflows.'}`)), h('div', { className: 'bar' }, h('span', { className: 'status-badge ' + (migrationPending || migrationExceptions ? 'warn' : 'good') }, migrationPending || migrationExceptions ? 'Reconciliation required' : 'ERP ledger active'), h('button', { type: 'button', onclick: () => { report = 'ERP account setup'; draw(); } }, 'Open ERP setup')))
      : h('div', { className: 'card erp-notice' }, h('b', {}, 'Ledger foundation pending'), h('p', {}, 'Run cashdesk-db/app25.sql to enable mapped accounts, fiscal periods, journal headers and balanced journal lines.'));
    const reportLabel = report === 'By branch' ? 'Branch P&L' : report;
    const hero = workspaceHero('ACCOUNTING CONTROL', reportLabel, 'Review financial statements, branch attribution, mapped accounts, and the ERP ledger from one transparent accounting workspace.', [
      ['View', reportLabel], ['Periods', String(months.length)], ['ERP accounts', String(erpLedger.accounts.length)]
    ]);
    const out = [hero, ledgerCard, h('div', { className: 'card grid' }, vl)];
    if (erpLedger.loaded) out.push(...periodControlPanel());
    if (report === 'ERP account setup') return [...out, ...erpAccountingSetupPanels()];
    if (report === 'Chart of accounts') return [...out, ...chartOfAccounts(row), ...pettyLinks()];
    out.push(...pettyWarning());
    if (!setup.opening) out.push(h('p', { className: 'msg' }, 'Opening balances are not loaded yet. Run the opening-balances file in Supabase.'));
    if (report === 'Profit and loss') out.push(grid([flow('Sales', t => t.revenue), flow('Commission', t => t.commission),
      ...Object.keys(at.at(-1).costs).sort().map(c => flow(c, t => t.costs[c] || 0)), flow('Total costs', t => t.costTotal),
      ...Object.keys(at.at(-1).income).sort().map(c => flow('Other income: ' + c, t => t.income[c] || 0)), flow('NET PROFIT', t => t.profit)], true));
    else if (report === 'Balance sheet') out.push(grid([level('Cash and bank', t => t.cash), level('Owed to you (incl. cash not banked)', t => t.receivables), level('Prepayments and deposits', t => t.prepayments),
      level('Equipment and fit-out', t => t.assets), level('Loans, drawings and deposits paid', t => t.other), level('Other assets', t => t.holdings), level('TOTAL ASSETS', t => t.totalAssets), level('Salaries owed', t => t.wagesDue), level('Bills and accruals unpaid', t => t.payables), level('Owed for petty cash (minus = cash still held)', t => t.pettyDue), level('VAT / tax (minus = paid ahead)', t => t.vat),
      level('Owner capital and funding', t => t.capital), level('Profit to date', t => t.profit), level('Other liabilities', t => t.liabilities), level('Equity accounts', t => t.equity), level('TOTAL LIABILITIES AND EQUITY', t => t.totalFunds), level('Difference (should be 0)', t => Math.round((t.totalAssets - t.totalFunds) * 100) / 100 || 0)]));
    else if (report === 'Cash flow') out.push(grid([flow('Received from sales and other income', t => t.receipts + t.otherReceipts), flow('Paid to run the business', t => -(t.paid + t.tax)), flow('Equipment and fit-out', t => -t.capexPaid),
      flow('Loans, drawings and deposits paid', t => -t.other), flow('Asset, liability and equity accounts', t => -t.moved),
      flow('Owner funding and other receipts', t => t.funding + t.transfers), flow('NET CASH CHANGE', t => t.receipts + t.otherReceipts - t.paid - t.tax - t.capexPaid + t.funding + t.transfers - t.other - t.moved), level('Closing cash', t => t.cash)], false));
    else {
      const [ml, pick] = monthField('Select month', months, true); pick.value = months.includes(month) ? month : ''; pick.onchange = () => { month = pick.value; draw(); }; out[0].append(ml);
      const i = months.indexOf(month), now = i < 0 ? at.at(-1) : at[i], before = i > 0 ? at[i - 1] : zero;
      const get = (s, k) => (now.sites[s]?.[k] || 0) - (before.sites[s]?.[k] || 0);
      const places = Object.keys(now.sites).filter(s => s !== 'Shared'), totalSales = sum(places.map(s => get(s, 'revenue')));
      // shared costs are split by each branch's share of sales
      const rows = places.map(s => { const revenue = get(s, 'revenue'), share = totalSales ? revenue / totalSales : 0, fees = get(s, 'commission') + get('Shared', 'commission') * share,
        direct = get(s, 'costs'), shared = get('Shared', 'costs') * share; return { s, revenue, fees, direct, shared, profit: revenue - fees - direct - shared }; });
      out.push(table([['Branch', r => r.s], ['Sales', r => money(r.revenue), 1], ['Commission', r => money(r.fees), 1], ['Own costs', r => money(r.direct), 1], ['Shared costs', r => money(r.shared), 1], ['Profit', r => money(r.profit), 1]], rows));
    }
    out.push(h('p', {}, 'Actuals only: what has been entered up to today. Budget and forecast come in stage 5.'));
    return out;
  },
  Plan() {
    const plans = forecastPlans(), activePlan = selectedForecastPlan();
    const planSetup = setupForForecastPlan(activePlan), data = { ...bookData(), setup: { ...planSetup, suppliers } };
    const [vl, view] = field('Report', '', ['Summary', 'Budget vs actual', 'Edit budget', 'Health check', 'Settings']);
    view.value = planView; view.onchange = () => { planView = view.value; draw(); };
    const head = h('div', { className: 'card planning-head' }, vl), out = [head, ...pettyWarning()];
    if (activePlan) {
      const [yl, yearPick] = field('Forecast plan', '', plans.map(p => [p.id, `${p.name || `${p.year} Forecast`} · ${planMonths(p).length} months`]));
      yearPick.value = activePlan.id;
      yearPick.onchange = () => { forecastPlanId = yearPick.value; planMonth = ''; draw(); };
      const startYear = String((+activePlan.year || +today().slice(0, 4)) + 1);
      const [newYearLabel, newYear] = field('New plan year', 'number');
      newYear.value = startYear; newYear.min = '2000'; newYear.max = '2099'; newYear.step = '1';
      const create = h('button', { type: 'button', onclick: async () => {
        const year = String(newYear.value).trim();
        if (!/^20\d{2}$/.test(year)) return void alert('Enter a four-digit year, for example 2028.');
        if (plans.some(p => String(p.year) === year)) { forecastPlanId = plans.find(p => String(p.year) === year).id; planMonth = ''; draw(); return; }
        try {
          const next = newForecastPlan(activePlan, year);
          await saveSetup('forecast_plans', [...plans, next].map(copyJson));
          forecastPlanId = next.id; planMonth = ''; await reload(); draw();
        } catch (e) { alert(e.message); }
      } }, `Start ${startYear} forecast plan`);
      head.append(h('div', { className: 'bar forecast-plan-toolbar' }, yl, newYearLabel, create), h('p', { className: 'hint' }, 'Each year is a separate forecast plan. Switching plans keeps the current year available while you prepare the next year without extending its months.'));
    }
    head.append(h('div', { className: 'bar planning-export-bar' }, h('button', { type: 'button', className: 'main', onclick: () => exportCurrentYearForecast().catch(e => alert(e.message)) }, 'Export current-year forecast workbook')));
    const budgetRows = budgetForForecastPlan(activePlan), planRows = plan || [], now = today().slice(0, 7), months = [...new Set(planMonths(activePlan).concat(budgetRows.map(b => b.day.slice(0, 7))))].sort();
    if (planView === 'Cash forecast') planView = 'Summary';
    if (planView === 'Health check') return [...out, ...healthCheck(planSetup, budgetRows, planRows)];
    if (planView === 'Settings') {
      const saveForecastPlan = async snapshot => {
        const all = forecastPlans().map(p => p.id === activePlan.id ? { ...p, ...copyJson(snapshot) } : p);
        await saveSetup('forecast_plans', all);
        // Keep legacy screens and imports aligned with the current-year plan.
        if (String(activePlan.year) === today().slice(0, 4)) for (const [key, value] of Object.entries(snapshot)) if (key !== 'assumptions') await saveSetup(key, value);
        if (String(activePlan.year) === today().slice(0, 4)) await saveSetup('assumptions', snapshot.assumptions);
      };
      return [...out, ...planSettings({ h, ok, sb, money, sum, monthName, saveSetup, reload, draw, setup: planSetup, budget: budgetRows, bank, saveForecastPlan })];
    }
    if (!activePlan || !months.length) return [...out, h('p', { className: 'msg' }, 'No forecast plan is configured yet. Open Settings or start a new year plan.')];
    const budgetAmount = (m, line) => sum(budgetRows.filter(b => b.day.startsWith(m) && b.line === line).map(b => b.amount));
    const monthEnd = m => new Date(Date.UTC(+m.slice(0, 4), +m.slice(5), 0)).toISOString().slice(0, 10);
    const chooser = () => {
      const [ml, pick] = monthField('Select month', months), [fl, future] = field('Open / create month', 'month');
      planMonth = /^\d{4}-\d{2}$/.test(planMonth) ? planMonth : (months.includes(now) ? now : months[0]);
      future.min = (setup.opening?.start || '2026-10-01').slice(0, 7);
      pick.value = months.includes(planMonth) ? planMonth : '';
      future.value = planMonth;
      pick.onchange = () => { planMonth = pick.value; future.value = planMonth; draw(); };
      future.onchange = () => {
        if (!/^\d{4}-\d{2}$/.test(future.value)) return;
        if (future.value < future.min) return void (future.value = future.min);
        planMonth = future.value; pick.value = months.includes(planMonth) ? planMonth : ''; draw();
      };
      head.append(h('div', { className: 'grid plan-month-picker' }, ml, fl));
      if (!months.includes(planMonth)) head.append(h('p', { className: 'hint' }, 'This month has no budget rows yet. Enter values in Edit budget and save to create the month.'));
    };
    if (planView === 'Summary') {
      const t = books(data, today()), before = books(data, new Date(Date.parse(now + '-01') - 864e5).toISOString().slice(0, 10));
      const card = (label, value) => h('div', { className: 'card' }, h('div', {}, label), h('div', { className: 'big' }, value));
      const ahead = expectedCash(planSetup, budgetRows, planRows), low = ahead.reduce((a, r) => !a || r.closing < a.closing ? r : a, null);
      const cleared = c => chequeStatus(c) === 'Cleared', open = cheques.filter(c => c.status === 'Pending' && !cleared(c));
      const soon = open.filter(c => (c.revised || c.day) <= later(90));
      const share = +today().slice(8) / +monthEnd(now).slice(8);
      const dueDays = +planSetup.assumptions?.general.dueSoon || 0, buffer = +planSetup.assumptions?.general.minCash || 0;
      const coming = open.filter(c => (c.revised || c.day) >= today() && (c.revised || c.day) <= later(dueDays));
      out.push(h('div', { className: 'grid' }, card('Cash and bank today', money(t.cash)), card('Profit to date (actual)', money(t.profit)),
        card('Sales this month', money(t.revenue - before.revenue)), card('Budget to today', money(budgetAmount(now, 'Sales') * share)),
        card('Cheques due in 90 days', money(sum(soon.map(c => c.amount)))), card('Bills unpaid', money(t.billsDue)),
        low ? card('Lowest forecast cash, ' + monthName(low.month), money(low.closing)) : []));
      const alerts = [
        dueDays && coming.length && `${coming.length} cheque(s) totalling ${money(sum(coming.map(c => c.amount)))} fall due in the next ${dueDays} days.`,
        buffer && low && low.closing < buffer && `Forecast cash falls below your minimum buffer of ${money(buffer)} in ${monthName(low.month)}.`,
        ahead.find(r => r.closing < 0) && `Cash is forecast to go below zero in ${monthName(ahead.find(r => r.closing < 0).month)}.`,
        open.some(c => (c.revised || c.day) < today()) && `${open.filter(c => (c.revised || c.day) < today()).length} cheque(s) past their date are still pending.`,
        bills.some(b => billStatus(b) === 'OVERDUE') && `${bills.filter(b => billStatus(b) === 'OVERDUE').length} bill(s) are overdue.`,
        bills.some(b => billStatus(b) === 'NO AMOUNT') && `${bills.filter(b => billStatus(b) === 'NO AMOUNT').length} bill(s) have no amount, so the totals leave them out.`,
      ].filter(Boolean);
      out.push(h('div', { className: 'card' }, h('b', {}, 'Needs attention'), alerts.length ? alerts.map(a => h('p', {}, a)) : h('p', {}, 'Nothing flagged.')));
    } else if (planView === 'Budget vs actual') {
      chooser();
      const t = books(data, monthEnd(planMonth) > today() ? today() : monthEnd(planMonth));
      const before = books(data, planMonth === months[0] ? '1900-01-01' : new Date(Date.parse(planMonth + '-01') - 864e5).toISOString().slice(0, 10));
      const started = planMonth <= now, actual = get => started ? get(t) - get(before) : 0;
      const costs = [...new Set([...budgetRows.map(b => b.line).filter(l => !['Sales', 'Commission', 'Capex', 'Owner funding', 'Loans (net in)'].includes(l)), ...Object.keys(t.costs)])];
      const row = (label, b, a, costLine) => ({ label, b, a, diff: costLine ? b - a : a - b });
      const rows = [row('Sales', budgetAmount(planMonth, 'Sales'), actual(x => x.revenue)), row('Commission', budgetAmount(planMonth, 'Commission'), actual(x => x.commission), true),
        ...costs.map(c => row(c, budgetAmount(planMonth, c), actual(x => x.costs[c] || 0), true)).filter(r => r.a || r.b)];
      const net = k => rows[0][k] - sum(rows.slice(1).map(r => r[k]));
      rows.push(row('NET PROFIT', net('b'), net('a')));
      out.push(table([['AED', r => r.label], ['Budget', r => money(r.b), 1], ['Actual', r => started ? money(r.a) : '', 1], ['Better / worse', r => started ? money(r.diff) : '', 1]], rows));
      if (planMonth === now) out.push(h('p', {}, 'This month is not finished: actuals are up to today, the budget is for the whole month.'));
    } else {
      chooser();
      const lines = [...new Set([...(planSetup.assumptions?.lines || []).map(l => l.name), ...budgetRows.map(b => b.line), 'Sales', 'Commission', 'Capex', 'Owner funding', 'Loans (net in)'])];
      const inputs = lines.map(l => { const [el, i] = field(l); i.inputMode = 'decimal'; i.value = budgetAmount(planMonth, l); return [l, el, i]; });
      out.push(form([h('p', { className: 'hint' }, 'For a new future month, the fields start at zero. Save the month once to make it available in Cash Calendar and future cash forecasts.'), h('div', { className: 'grid' }, inputs.map(x => x[1]))], async () => {
        const rows = inputs.map(([line, , i]) => ({ day: planMonth + '-01', line, amount: Number(i.value.replace(/,/g, '') || 0) }));
        if (rows.some(r => Number.isNaN(r.amount))) throw new Error('Use numbers only.');
        ok(await sb.from('cd_budget').upsert(rows, { onConflict: 'day,line' }));
      }));
    }
    return out;
  },
};

// lowest expected cash in each month from today, taken from the Monthly screen's own live balance
function expectedCash(forecastSetup = setup, forecastBudget = budget || [], forecastPlan = plan || []) {
  if (!forecastPlan) return [];
  const budgetRows = forecastBudget || [], planRows = forecastPlan || [];
  const last = [...budgetRows, ...planRows].map(x => x.day.slice(0, 7)).sort().pop(), out = [];
  for (let m = today().slice(0, 7); last && m <= last; m = new Date(Date.UTC(+m.slice(0, 4), +m.slice(5), 1)).toISOString().slice(0, 7)) {
    const days = books.monthly({ setup: { ...forecastSetup, suppliers }, bank, bills, cheques }, planRows, budgetRows, m, today()).days.filter(d => d.day >= today());
    if (days.length) out.push({ month: m, closing: Math.min(...days.map(d => d.live)) });
  }
  return out;
}

// supplier statement: invoices and payments with a running balance
function statement(s) {
  let balance = 0;
  const rows = [...bills.filter(b => b.supplier === s.name).map(b => ({ day: b.day, what: 'Invoice', ref: b.invoice_no, debit: b.gross, credit: 0 })),
    ...credits.filter(c => c.supplier === s.name).map(c => ({ day: c.day, what: 'Credit note', ref: c.invoice_no, debit: 0, credit: -c.amount })),
    ...paymentsTo(s.name).map(b => ({ day: b.day, what: 'Payment', ref: b.ref, debit: 0, credit: +b.money_out }))]
    .sort((a, b) => a.day.localeCompare(b.day) || b.debit - a.debit).map(r => ({ ...r, balance: balance += r.debit - r.credit }));
  return [h('h3', {}, `Statement: ${s.name}, ${nice(today())}`), h('button', { className: 'noprint', onclick: () => print() }, 'Print'),
    table([['Date', r => nice(r.day)], ['Type', r => r.what], ['Ref', r => r.ref], ['Invoice', r => r.debit ? money(r.debit) : '', 1], ['Paid / credit', r => r.credit ? money(r.credit) : '', 1], ['Balance', r => money(r.balance), 1]], rows)];
}

// Reports tab. Every report is a plain model { head, rows, total } so the screen, the drill-down and the
// Excel / PDF files all show the same numbers. A row is { c: cells, d: {column: () => detail model}, open, strong }.
let repId = 'pl', repFrom = '', repTo = '', repAccount = '', repBranch = '';
window.woflClient = () => sb; // export.js prints who made the file
const REPORTS = [
  ['Management', window.WoflMgmt.LIST],
  ['Financial statements', [['pl', 'Profit and loss'], ['bs', 'Balance sheet'], ['cf', 'Cash flow'], ['cashlive', 'Cashflow Situation'], ['branch', 'Profit by branch']]],
  ['Sales', [['smonth', 'Sales summary by month'], ['scompare', 'Sales comparison actual vs forecast'], ['sday', 'Sales by day'], ['sbranch', 'Sales by branch'], ['schannel', 'Sales by channel'], ['sreg', 'Sales register'], ['sacct', 'Sales by ERP account']]],
  ['VAT', [['vret', 'VAT return summary'], ['svat', 'Output VAT on sales'], ['vin', 'Input VAT register'], ['vsup', 'Input VAT by supplier'], ['vledger', 'VAT check against ERP ledger']]],
  ['Vendors and bills', [['ageing', 'Amounts owed (ageing)'], ['bills', 'Bills'], ['vpay', 'Payments to vendors'], ['cheques', 'Cheques'], ['unbilled', 'Payments without a bill']]],
  ['Bank and expenses', [['statement', 'Account statement'], ['spend', 'Spending by category'], ['types', 'Money in and out by type']]],
  ['Procurement', [['erpprocvendor', 'Spend by vendor'], ['erpprocitem', 'Spend by item'], ['erpprocaccount', 'Spend by account'], ['erpprocpo', 'Purchase order register'], ['erpprocpayables', 'Payables register'], ['erpap', 'Accounts payable ageing']]],
  ['People', [['payroll', 'Payroll register'], ['payrollbranch', 'Payroll cost by branch']]],
  ['ERP ledger', [['erppnl', 'Posted ERP P&L'], ['erpbranch', 'Posted ERP P&L by branch']]],
];
const cents = v => Math.round((+v || 0) * 100) / 100 || 0;
const dayBefore = d => new Date(Date.parse(d) - 864e5).toISOString().slice(0, 10);
const monthEnd = m => new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7), 0)).toISOString().slice(0, 10);
const inRange = d => d >= repFrom && d <= repTo;
const columnTotal = (rows, i) => cents(sum(rows.map(r => r.c[i])));
const totalRow = (head, rows, from = 1) => ['Total', ...head.slice(1).map((_, i) => i + 1 >= from ? columnTotal(rows, i + 1) : '')];

function postedErpLines() {
  const accounts = new Map((erpLedger.accounts || []).map(a => [a.id, a]));
  return (erpJournal.entries || []).filter(e => e.status === 'posted' && inRange(e.entry_date)).flatMap(e => (erpJournal.lines || []).filter(l => l.journal_entry_id === e.id).map(l => ({ e, l, a: accounts.get(l.account_id) }))).filter(x => x.a && ['revenue', 'expense'].includes(x.a.account_type) && (!repBranch || String(x.l.branch_id || x.e.branch_id || '') === repBranch));
}
function erpPostedPnl() {
  const rows = new Map();
  for (const { l, a } of postedErpLines()) {
    const row = rows.get(a.id) || { name: `${a.code} · ${a.name}`, type: a.account_type, revenue: 0, expense: 0 };
    if (a.account_type === 'revenue') row.revenue += (+l.credit || 0) - (+l.debit || 0);
    else row.expense += (+l.debit || 0) - (+l.credit || 0);
    rows.set(a.id, row);
  }
  const out = [...rows.values()].sort((a, b) => a.name.localeCompare(b.name)).map(r => ({ c: [r.name, r.type, cents(r.revenue), cents(r.expense), cents(r.revenue - r.expense)] }));
  const pending = (erpMigration.summary || []).reduce((n, r) => n + (+r.pending || 0), 0);
  return { head: ['Account', 'Type', 'Revenue', 'Expenses', 'Net'], rows: out, total: ['Total', '', columnTotal(out, 2), columnTotal(out, 3), columnTotal(out, 4)], note: erpJournal.loaded ? (pending ? `Posted ERP journals. ${pending} historical row(s) still need reconciliation.` : 'Posted ERP journals with complete historical coverage.') : 'The ERP journal register is not connected yet.' };
}
function erpPostedBranchPnl() {
  const rows = new Map();
  for (const { e, l, a } of postedErpLines()) {
    const id = l.branch_id || e.branch_id || 'company';
    const row = rows.get(id) || { branch: id === 'company' ? 'Company-wide' : branchName(id), revenue: 0, expense: 0 };
    if (a.account_type === 'revenue') row.revenue += (+l.credit || 0) - (+l.debit || 0);
    else row.expense += (+l.debit || 0) - (+l.credit || 0);
    rows.set(id, row);
  }
  const out = [...rows.values()].sort((a, b) => a.branch.localeCompare(b.branch)).map(r => ({ c: [r.branch, cents(r.revenue), cents(r.expense), cents(r.revenue - r.expense)] }));
  const pending = (erpMigration.summary || []).reduce((n, r) => n + (+r.pending || 0), 0);
  return { head: ['Branch', 'Revenue', 'Expenses', 'Net'], rows: out, total: totalRow(['Branch', 'Revenue', 'Expenses', 'Net'], out), note: erpJournal.loaded ? (pending ? `Posted revenue and expense journals grouped by branch. ${pending} historical row(s) still need reconciliation.` : 'Posted revenue and expense journals grouped by branch with complete historical coverage.') : 'The ERP journal register is not connected yet.' };
}
function erpApAgeing() {
  if (!erpProcurement.loaded) return { head: ['Invoice', 'Vendor', 'Due', 'Branch', 'Bucket', 'Outstanding'], rows: [], note: erpProcurement.error || 'The ERP procurement register is not connected yet.' };
  const paid = procurementPaidThrough(repTo);
  const bucket = days => days < 0 ? 'Not due' : days <= 30 ? '1–30 days' : days <= 60 ? '31–60 days' : days <= 90 ? '61–90 days' : '90+ days';
  const rows = (erpProcurement.bills || []).filter(b => b.status === 'posted' && b.invoice_date <= repTo && (!repBranch || String(b.branch_id || '') === repBranch)).map(b => {
    const outstanding = cents((+b.total_amount || 0) - (paid.get(b.id) || 0));
    const due = b.due_date || b.invoice_date, age = Math.floor((Date.parse(repTo) - Date.parse(due)) / 864e5), vendor = (suppliers || []).find(v => String(v.id) === String(b.vendor_id))?.name || `Vendor ${b.vendor_id}`;
    return { c: [b.invoice_no, vendor, nice(due), branchName(b.branch_id), bucket(age), outstanding] };
  }).filter(r => r.c[5] > 0).sort((a, b) => b.c[5] - a.c[5]);
  return { head: ['Invoice', 'Vendor', 'Due', 'Branch', 'Bucket', 'Outstanding'], rows, total: ['Total', '', '', '', '', columnTotal(rows, 5)], note: `Posted ERP vendor bills outstanding as at ${nice(repTo)}. Payments are counted through the report date.` };
}

const procurementBillActive = b => b && !['rejected', 'cancelled', 'void'].includes(String(b.status || '').toLowerCase());
const procurementBillNet = b => cents(b?.subtotal ?? sum((erpProcurement.billLines || []).filter(l => l.vendor_bill_id === b?.id).map(l => l.net_amount ?? (+l.quantity || 0) * (+l.unit_price || 0))));
const procurementBillVat = b => cents(b?.vat_amount ?? sum((erpProcurement.billLines || []).filter(l => l.vendor_bill_id === b?.id).map(l => l.vat_amount ?? ((+l.quantity || 0) * (+l.unit_price || 0) * (+l.vat_rate || 0) / 100))));
const procurementBillGross = b => cents(b?.total_amount ?? procurementBillNet(b) + procurementBillVat(b));
function procurementPaidThrough(asAt = repTo) {
  const paid = new Map();
  for (const p of erpProcurement.payments || []) {
    if ((p.status || 'allocated') !== 'allocated' || (p.paid_on && p.paid_on > asAt)) continue;
    paid.set(p.vendor_bill_id, cents((paid.get(p.vendor_bill_id) || 0) + (+p.amount || 0)));
  }
  return paid;
}
function procurementReportBills({ postedOnly = false, inPeriod = true } = {}) {
  return (erpProcurement.bills || []).filter(b => procurementBillActive(b) && (!postedOnly || b.status === 'posted') && (!inPeriod || inRange(b.invoice_date)) && (!repBranch || String(b.branch_id || '') === repBranch));
}
function procurementBillLinesForReport({ postedOnly = false } = {}) {
  const bills = procurementReportBills({ postedOnly });
  const byId = new Map(bills.map(b => [b.id, b]));
  return (erpProcurement.billLines || []).filter(l => byId.has(l.vendor_bill_id)).map(l => ({ ...l, bill: byId.get(l.vendor_bill_id) }));
}
const procurementLineNet = l => cents(l?.net_amount ?? ((+l?.quantity || 0) * (+l?.unit_price || 0)));
const procurementLineVat = l => cents(l?.vat_amount ?? ((+l?.quantity || 0) * (+l?.unit_price || 0) * (+l?.vat_rate || 0) / 100));
const procurementLineGross = l => cents(procurementLineNet(l) + procurementLineVat(l));
const procurementAccountName = id => {
  const a = (erpLedger.accounts || []).find(x => String(x.id) === String(id));
  return a ? `${a.code} · ${a.name}` : id ? `Account ${id}` : 'Unmapped / choose account';
};
function erpProcurementSpendByVendor() {
  if (!erpProcurement.loaded) return { head: ['Vendor', 'Bills', 'Net', 'VAT', 'Gross', 'Paid', 'Outstanding'], rows: [], note: erpProcurement.error || 'The ERP procurement register is not connected yet.' };
  const paid = procurementPaidThrough(repTo), groups = new Map();
  for (const b of procurementReportBills()) {
    const key = String(b.vendor_id || 'none'), row = groups.get(key) || { vendor: (suppliers || []).find(v => String(v.id) === key)?.name || `Vendor ${key}`, bills: 0, net: 0, vat: 0, gross: 0, paid: 0 };
    row.bills++; row.net += procurementBillNet(b); row.vat += procurementBillVat(b); row.gross += procurementBillGross(b); row.paid += paid.get(b.id) || 0; groups.set(key, row);
  }
  const rows = [...groups.values()].map(r => { const paidAmount = cents(r.paid); return { c: [r.vendor, r.bills, cents(r.net), cents(r.vat), cents(r.gross), paidAmount, cents(r.gross - paidAmount)] }; }).sort((a, b) => b.c[4] - a.c[4]);
  return { head: ['Vendor', 'Bills', 'Net', 'VAT', 'Gross', 'Paid', 'Outstanding'], rows, total: totalRow(['Vendor', 'Bills', 'Net', 'VAT', 'Gross', 'Paid', 'Outstanding'], rows), counts: [1], note: `Active vendor bills dated ${nice(repFrom)} to ${nice(repTo)}. Payments are counted through ${nice(repTo)}.` };
}
function erpProcurementSpendByItem() {
  if (!erpProcurement.loaded) return { head: ['Item', 'Unit', 'Quantity', 'Net', 'VAT', 'Gross', 'Vendors', 'Bills'], rows: [], note: erpProcurement.error || 'The ERP procurement register is not connected yet.' };
  const groups = new Map();
  for (const l of procurementBillLinesForReport()) {
    const item = String(l.item_label || 'Unlabelled item').trim() || 'Unlabelled item', unit = String(l.unit || 'each').trim() || 'each', key = `${item.toLowerCase()}|${unit.toLowerCase()}`;
    const row = groups.get(key) || { item, unit, qty: 0, net: 0, vat: 0, gross: 0, vendors: new Set(), bills: new Set() };
    row.qty += +l.quantity || 0; row.net += procurementLineNet(l); row.vat += procurementLineVat(l); row.gross += procurementLineGross(l); row.vendors.add(l.bill.vendor_id); row.bills.add(l.vendor_bill_id); groups.set(key, row);
  }
  const rows = [...groups.values()].map(r => ({ c: [r.item, r.unit, cents(r.qty), cents(r.net), cents(r.vat), cents(r.gross), r.vendors.size, r.bills.size] })).sort((a, b) => b.c[5] - a.c[5]);
  return { head: ['Item', 'Unit', 'Quantity', 'Net', 'VAT', 'Gross', 'Vendors', 'Bills'], rows, total: ['Total', '', columnTotal(rows, 2), columnTotal(rows, 3), columnTotal(rows, 4), columnTotal(rows, 5), '', ''], counts: [2, 6, 7], note: `Bill lines grouped by item and unit for ${nice(repFrom)} to ${nice(repTo)}. No stock quantities are maintained.` };
}
function erpProcurementSpendByAccount() {
  if (!erpProcurement.loaded) return { head: ['Posting account', 'Lines', 'Net', 'VAT', 'Gross'], rows: [], note: erpProcurement.error || 'The ERP procurement register is not connected yet.' };
  const groups = new Map();
  for (const l of procurementBillLinesForReport()) {
    const key = String(l.account_id || 'unmapped'), row = groups.get(key) || { account: procurementAccountName(l.account_id), lines: 0, net: 0, vat: 0, gross: 0 };
    row.lines++; row.net += procurementLineNet(l); row.vat += procurementLineVat(l); row.gross += procurementLineGross(l); groups.set(key, row);
  }
  const rows = [...groups.values()].map(r => ({ c: [r.account, r.lines, cents(r.net), cents(r.vat), cents(r.gross)] })).sort((a, b) => b.c[4] - a.c[4]);
  return { head: ['Posting account', 'Lines', 'Net', 'VAT', 'Gross'], rows, total: totalRow(['Posting account', 'Lines', 'Net', 'VAT', 'Gross'], rows), counts: [1], note: `Bill lines grouped by the selected chart-of-accounts posting account. Unmapped lines are shown separately for cleanup.` };
}
function erpProcurementPoRegister() {
  if (!erpProcurement.loaded) return { head: ['Date', 'PO', 'Vendor', 'Branch', 'Status', 'Net', 'VAT', 'Total'], rows: [], note: erpProcurement.error || 'The ERP procurement register is not connected yet.' };
  const rows = (erpProcurement.orders || []).filter(o => inRange(o.ordered_on) && (!repBranch || String(o.branch_id || '') === repBranch)).map(o => ({ c: [nice(o.ordered_on), o.po_no, (suppliers || []).find(v => String(v.id) === String(o.vendor_id))?.name || `Vendor ${o.vendor_id}`, branchName(o.branch_id), o.status, cents(o.subtotal), cents(o.vat_amount), cents(o.total_amount)] })).sort((a, b) => a.c[0].localeCompare(b.c[0]));
  return { head: ['Date', 'PO', 'Vendor', 'Branch', 'Status', 'Net', 'VAT', 'Total'], rows, total: totalRow(['Date', 'PO', 'Vendor', 'Branch', 'Status', 'Net', 'VAT', 'Total'], rows, 5), note: `Purchase orders dated ${nice(repFrom)} to ${nice(repTo)}. This register tracks commitments, not inventory.` };
}
function erpProcurementPayables() {
  if (!erpProcurement.loaded) return { head: ['Invoice date', 'Invoice', 'Vendor', 'Due', 'Branch', 'Total', 'Paid', 'Outstanding', 'State'], rows: [], note: erpProcurement.error || 'The ERP procurement register is not connected yet.' };
  const paid = procurementPaidThrough(repTo);
  const rows = procurementReportBills({ postedOnly: true }).map(b => {
    const total = procurementBillGross(b), paidAmount = cents(paid.get(b.id) || 0), outstanding = cents(total - paidAmount);
    return { c: [nice(b.invoice_date), b.invoice_no, (suppliers || []).find(v => String(v.id) === String(b.vendor_id))?.name || `Vendor ${b.vendor_id}`, b.due_date ? nice(b.due_date) : '—', branchName(b.branch_id), total, paidAmount, outstanding, outstanding > 0 ? 'Open' : 'Settled'] };
  }).sort((a, b) => String(a.c[3]).localeCompare(String(b.c[3])));
  return { head: ['Invoice date', 'Invoice', 'Vendor', 'Due', 'Branch', 'Total', 'Paid', 'Outstanding', 'State'], rows, total: ['Total', '', '', '', '', columnTotal(rows, 5), columnTotal(rows, 6), columnTotal(rows, 7), ''], note: `Posted Accounts Payable bills dated ${nice(repFrom)} to ${nice(repTo)}. Paid amounts are counted through ${nice(repTo)}.` };
}
function payrollReportRows() {
  const slips = wageData?.slips || [];
  const branchMatch = value => {
    if (!repBranch) return true;
    const text = String(value || '').trim();
    const b = erpCore.branches.find(x => String(x.id) === repBranch);
    return !!b && [b.name, b.code, b.id].some(v => same(v, text));
  };
  return slips.filter(s => {
    const day = s.period ? `${s.period}-01` : '';
    return day >= repFrom && day <= repTo && branchMatch(s.branch);
  });
}
function payrollRegisterReport() {
  if (!wageData) return { head: ['Period', 'Employee', 'Branch', 'Run', 'Gross', 'Deductions', 'Net', 'Paid'], rows: [], note: 'Payroll records are restricted to authorised payroll administrators. Sign in with a Finance Desk payroll account to include this report.' };
  const rows = payrollReportRows().sort((a, b) => String(a.period).localeCompare(String(b.period)) || String(a.employee_name).localeCompare(String(b.employee_name))).map(s => ({ c: [s.period || '—', s.employee_name || s.employee_code || '—', s.branch || 'Unassigned', s.run || 'Salary', cents(s.gross), cents(s.total_deductions), cents(s.net), s.paid_at ? nice(s.paid_at) : 'Unpaid'] }));
  return { head: ['Period', 'Employee', 'Branch', 'Run', 'Gross', 'Deductions', 'Net', 'Paid'], rows, total: ['Total', '', '', '', columnTotal(rows, 4), columnTotal(rows, 5), columnTotal(rows, 6), ''], note: `Payroll payslips issued between ${nice(repFrom)} and ${nice(repTo)}. Branch is the branch assigned during payroll planning; blank values remain Unassigned.` };
}
function payrollBranchReport() {
  if (!wageData) return { head: ['Branch', 'Payslips', 'Gross', 'Deductions', 'Net'], rows: [], note: 'Payroll records are restricted to authorised payroll administrators. Sign in with a Finance Desk payroll account to include this report.' };
  const groups = new Map();
  for (const s of payrollReportRows()) {
    const key = s.branch || 'Unassigned', row = groups.get(key) || { branch: key, slips: 0, gross: 0, deductions: 0, net: 0 };
    row.slips++; row.gross += +s.gross || 0; row.deductions += +s.total_deductions || 0; row.net += +s.net || 0; groups.set(key, row);
  }
  const rows = [...groups.values()].map(r => ({ c: [r.branch, r.slips, cents(r.gross), cents(r.deductions), cents(r.net)] })).sort((a, b) => b.c[4] - a.c[4]);
  return { head: ['Branch', 'Payslips', 'Gross', 'Deductions', 'Net'], rows, total: totalRow(['Branch', 'Payslips', 'Gross', 'Deductions', 'Net'], rows, 2), note: `Payroll cost grouped by the assigned employee branch for ${nice(repFrom)} to ${nice(repTo)}. Unassigned employees are shown separately for cleanup.` };
}

// one line of an entry list, whatever kind of record it is
function describe(x) {
  if (!x) return { day: '', kind: 'Opening balance', text: '' };
  if (x.wage) return { day: x.day, kind: 'Salary', text: x.notes };
  if (x.petty) return { day: x.day, kind: 'Petty cash', text: x.notes };
  if (sales.includes(x)) return { day: x.day, kind: 'Sale', text: x.branch || '', open: () => { tab = 'Sales'; draw(x); } };
  if (bank.includes(x)) return { day: x.day, kind: x.type || 'Bank', text: [x.payee || x.category, x.ref].filter(Boolean).join(' · '), open: () => { tab = 'Bank'; draw(x); } };
  if (bills.includes(x)) return { day: x.day, kind: 'Bill', text: `${x.supplier} · ${x.invoice_no}`, open: () => { tab = 'Procurement'; procVendorId = String(suppliers.find(s => s.name === x.supplier)?.id || ''); openVendor = x.supplier; mode = ''; draw(x); } };
  if (cheques.includes(x)) return { day: x.revised || x.day, kind: 'Cheque', text: [x.payee, x.cheque_no].filter(Boolean).join(' · '), open: () => { tab = 'Cheques'; draw(x); } };
  return { day: x.day || '', kind: 'Entry', text: x.payee || '' };
}
// entries behind a figure: [record, amount] pairs, newest first
function entries(title, pairs) {
  const rows = pairs.map(([item, v]) => { const d = describe(item); return { day: d.day, c: [d.day ? nice(d.day) : '', d.kind, d.text, cents(v)], open: d.open }; })
    .sort((a, b) => b.day.localeCompare(a.day));
  return { title, head: ['Date', 'Entry', 'Details', 'AED'], rows, total: ['Total', '', '', cents(sum(pairs.map(p => p[1])))] };
}

// accounting totals on a date, with what each entry added to them
function ledger(exVat) {
  const data = exVat ? { ...bookData(), exVat: true } : bookData();
  const start = setup.opening?.start || '2026-10-01', seen = new Map();
  const at = date => {
    if (!seen.has(date)) {
      const log = [], t = books(data, date, log), by = new Map();
      for (const [key, item, v] of log) { const m = by.get(key) || by.set(key, new Map()).get(key); m.set(item, (m.get(item) || 0) + v); }
      seen.set(date, { t, by });
    }
    return seen.get(date);
  };
  const zero = () => at('1900-01-01');
  // what was there before a period: anything earlier than the books belongs to the first period, as in Accounts
  // only when the report starts in the books' first month, so no month is ever counted twice
  const prior = from => from <= start && repFrom.slice(0, 7) === start.slice(0, 7) ? zero() : at(dayBefore(from));
  // a line is a list of [total, sign]; this gives each entry's share of it
  const parts = (snap, line) => {
    const out = new Map();
    for (const [key, sign] of line) {
      if (key === 'opening') { out.set(null, (out.get(null) || 0) + sign); continue; }
      for (const [item, v] of snap.by.get(key) || []) out.set(item, (out.get(item) || 0) + sign * v);
    }
    return out;
  };
  const list = (line, to, before) => {
    const now = parts(at(to), line), was = before ? parts(before, line) : new Map();
    return [...new Set([...now.keys(), ...was.keys()])].map(i => [i, (now.get(i) || 0) - (was.get(i) || 0)]).filter(p => Math.abs(p[1]) > 0.004);
  };
  return { at, prior, list, start };
}
function periods() {
  const out = [];
  for (let m = repFrom.slice(0, 7); m <= repTo.slice(0, 7); m = new Date(Date.parse(monthEnd(m)) + 864e5).toISOString().slice(0, 7)) {
    const from = m + '-01' > repFrom ? m + '-01' : repFrom, to = monthEnd(m) < repTo ? monthEnd(m) : repTo;
    out.push({ label: monthName(m), from, to });
  }
  return out;
}

// profit and loss, balance sheet and cash flow share one layout; lines are [label, parts, 'level' | '', strong]
function statementReport(title, make) {
  const books_ = ledger(true), cols = periods(), lines = make(books_);
  const flows = lines.some(l => l[2] !== 'level');
  const total = cols.length > 1 && title !== 'Balance sheet';
  const rows = lines.map(([label, line, type, strong]) => {
    const level = type === 'level', d = {};
    const ranges = cols.map(c => ({ name: c.label, to: c.to, before: level ? null : books_.prior(c.from) }));
    if (total) ranges.push({ name: 'Total', to: repTo, before: level ? null : books_.prior(repFrom) });
    const c = [label, ...ranges.map((r, i) => {
      const found = () => books_.list(line, r.to, r.before);
      d[i + 1] = () => entries(`${label} · ${r.name}`, found());
      return cents(sum(found().map(p => p[1])));
    })];
    return { c, d, strong };
  });
  const head = ['AED', ...cols.map(c => c.label), ...(total ? ['Total'] : [])];
  return { head, rows, note: title === 'Balance sheet' ? 'Each column is the position at the end of that month, or on the To date.' : flows ? 'Actual entries only. Tap a figure to see its entries.' : '' };
}
const openingCash = () => sum(setup.accounts.map(a => a.opening));
const line = (...keys) => keys.map(k => k.startsWith('-') ? [k.slice(1), -1] : [k, 1]);
const builders = {
  erppnl: erpPostedPnl,
  erpbranch: erpPostedBranchPnl,
  erpap: erpApAgeing,
  erpprocvendor: erpProcurementSpendByVendor,
  erpprocitem: erpProcurementSpendByItem,
  erpprocaccount: erpProcurementSpendByAccount,
  erpprocpo: erpProcurementPoRegister,
  erpprocpayables: erpProcurementPayables,
  payroll: payrollRegisterReport,
  payrollbranch: payrollBranchReport,
  pl: () => statementReport('Profit and loss', b => {
    const last = b.at(repTo).t, costs = Object.keys(last.costs).sort(), income = Object.keys(last.income).sort();
    return [['Sales', line('revenue')], ['Commission', line('commission')], ...costs.map(c => [c, line('cost:' + c)]),
      ['Total costs', line(...costs.map(c => 'cost:' + c)), '', true], ...income.map(c => ['Other income: ' + c, line('income:' + c)]),
      ['NET PROFIT', line('revenue', '-commission', ...costs.map(c => '-cost:' + c), ...income.map(c => 'income:' + c)), '', true]];
  }),
  bs: () => statementReport('Balance sheet', b => {
    const last = b.at(repTo).t, o = setup.opening || {}, cash = openingCash(), due = +o.receivables || 0, pre = +o.prepayments || 0;
    const opening = v => ['opening', v];
    const profit = line('revenue', '-commission', ...Object.keys(last.costs).map(c => '-cost:' + c), ...Object.keys(last.income).map(c => 'income:' + c));
    const assets = {
      'Cash and bank': [opening(cash), ...line('cash')], 'Owed to you (incl. cash not banked)': [opening(due), ...line('revenue', '-commission', '-receipts', 'expoFees')],
      'Prepayments and deposits': [opening(pre), ...line('prepaid')], 'Equipment and fit-out': line('assets'), 'Loans, drawings and deposits paid': line('other'), 'Other assets': line('holdings'),
    };
    const funds = {
      'Bills and accruals unpaid': line('payables'), 'Owed for petty cash (minus = cash still held)': line('pettyDue'), 'Salaries owed': line('wagesDue'), 'VAT / tax (minus = paid ahead)': line('-tax'), 'Owner capital and funding': [opening(cash + due + pre), ...line('-preStart', 'funding', 'transfers')],
      'Profit to date': profit, 'Other liabilities': line('liabilities'), 'Equity accounts': line('equity'),
    };
    const level = ([label, parts]) => [label, parts, 'level'];
    const all = side => Object.values(side).flat();
    return [...Object.entries(assets).map(level), ['TOTAL ASSETS', all(assets), 'level', true], ...Object.entries(funds).map(level),
      ['TOTAL LIABILITIES AND EQUITY', all(funds), 'level', true], ['Difference (should be 0)', [...all(assets), ...all(funds).map(([k, s]) => [k, -s])], 'level']];
  }),
  cf: () => statementReport('Cash flow', () => [
    ['Received from sales and other income', line('receipts', 'otherReceipts')], ['Paid to run the business', line('-paid', '-tax')], ['Equipment and fit-out', line('-capexPaid')],
    ['Loans, drawings and deposits paid', line('-other')], ['Asset, liability and equity accounts', line('-moved')], ['Owner funding and other receipts', line('funding', 'transfers')],
    ['NET CASH CHANGE', line('receipts', 'otherReceipts', '-paid', '-tax', '-capexPaid', 'funding', 'transfers', '-other', '-moved'), '', true],
    ['Closing cash', [['opening', openingCash()], ['cash', 1]], 'level', true]]),
  branch: () => {
    const b = ledger(true), before = b.prior(repFrom);
    const found = (site, k) => b.list(line(`site:${site}:${k}`), repTo, before), value = (site, k) => sum(found(site, k).map(p => p[1]));
    const places = Object.keys(b.at(repTo).t.sites).filter(s => s !== 'Shared'), allSales = sum(places.map(s => value(s, 'revenue')));
    // shared commission and costs are split by each branch's share of sales, as in Accounts
    const sharedPairs = [...found('Shared', 'costs')], sharedFees = value('Shared', 'commission'), shared = value('Shared', 'costs');
    const rows = places.map(s => {
      const revenue = value(s, 'revenue'), share = allSales ? revenue / allSales : 0, fees = value(s, 'commission') + sharedFees * share, direct = value(s, 'costs'), part = shared * share;
      return { c: [s, cents(revenue), cents(fees), cents(direct), cents(part), cents(revenue - fees - direct - part)], d: {
        1: () => entries(`${s} · Sales`, found(s, 'revenue')), 3: () => entries(`${s} · Own costs`, found(s, 'costs')),
        4: () => entries(`All shared costs (${s} carries ${(share * 100).toFixed(1)}%)`, sharedPairs) } };
    });
    const head = ['Branch', 'Sales', 'Commission', 'Own costs', 'Shared costs', 'Profit'];
    return { head, rows, total: totalRow(head, rows), note: allSales || !shared ? '' : 'There are no branch sales in these dates, so shared costs are not split.' };
  },
  sday: () => {
    const list = sales.filter(s => inRange(s.day)), channels = setup.channels.filter(c => list.some(s => s.amounts[c.name])).map(c => c.name);
    const rows = [...new Set(list.map(s => s.day))].sort().map(day => {
      const own = list.filter(s => s.day === day), total = sum(own.map(gross)), fee = sum(own.map(feeOf));
      const detail = () => entries(`Sales · ${nice(day)}`, own.map(s => [s, gross(s)]));
      return { c: [nice(day), ...channels.map(c => cents(sum(own.map(s => s.amounts[c])))), cents(total), cents(fee), cents(total - fee)], d: { [channels.length + 1]: detail } };
    });
    const head = ['Date', ...channels, 'Gross', 'Commission', 'Net'];
    return { head, rows, total: totalRow(head, rows) };
  },
  sbranch: () => {
    const list = sales.filter(s => inRange(s.day));
    const rows = [...new Set(list.map(s => s.branch))].sort().map(name => {
      const own = list.filter(s => s.branch === name), total = sum(own.map(gross)), fee = sum(own.map(feeOf));
      const detail = () => entries(`Sales · ${name}`, own.map(s => [s, gross(s)]));
      return { c: [name, own.length, cents(total), cents(fee), cents(total - fee)], d: { 2: detail } };
    });
    const head = ['Branch', 'Entries', 'Gross', 'Commission', 'Net'];
    return { head, rows, total: totalRow(head, rows), counts: [1] };
  },
  schannel: () => {
    const list = sales.filter(s => inRange(s.day)), all = sum(list.map(gross));
    const names = [...new Set([...setup.channels.map(c => c.name), ...list.flatMap(s => Object.keys(s.amounts))])];
    const rows = names.map(name => {
      const own = list.filter(s => +s.amounts[name]), total = sum(own.map(s => s.amounts[name])), fee = sum(own.map(s => feeFor(s, name)));
      return { c: [name, cents(total), cents(fee), cents(total - fee), all ? cents(total / all * 100) : 0], d: { 1: () => entries(`Sales · ${name}`, own.map(s => [s, s.amounts[name]])) } };
    }).filter(r => r.c[1]);
    const head = ['Channel', 'Gross', 'Commission', 'Net', '% of sales'];
    return { head, rows, total: [...totalRow(head, rows).slice(0, 4), rows.length ? 100 : 0] };
  },
  svat: () => {
    const list = sales.filter(s => inRange(s.day));
    const rows = [...new Set(list.map(s => s.branch))].sort().flatMap(branch => {
      const own = list.filter(s => s.branch === branch);
      return [...new Set(own.flatMap(s => Object.keys(s.amounts)))].sort().map(name => {
        const used = own.filter(s => +s.amounts[name]), total = cents(sum(used.map(s => s.amounts[name])));
        return { c: [branch, name, total, vatOf(total), exVat(total)], d: { 2: () => entries(`Sales · ${branch} · ${name}`, used.map(s => [s, s.amounts[name]])) } };
      }).filter(r => r.c[2]);
    });
    const head = ['Branch', 'Channel', 'Sales incl. VAT', 'VAT 5%', 'Sales excl. VAT'];
    return { head, rows, total: totalRow(head, rows, 2), note: 'All sales are taken as standard-rated at 5%, with VAT included in the amount.' };
  },
  ageing: () => {
    const upto = bills.filter(b => b.day <= repTo), paidOn = books.allocate(bank.filter(b => b.day <= repTo), upto, cheques, suppliers).paid;
    const open = upto.map(b => ({ b, owe: cents(b.amount - (paidOn.get(b) || 0)), age: Math.round((Date.parse(repTo) - Date.parse(dueDate(b))) / 864e5) })).filter(x => x.owe > 0);
    const bands = [['Not due', a => a <= 0], ['1-30 days', a => a > 0 && a <= 30], ['31-60', a => a > 30 && a <= 60], ['61-90', a => a > 60 && a <= 90], ['Over 90', a => a > 90]];
    const rows = [...new Set(open.map(x => x.b.supplier))].sort().map(name => {
      const own = open.filter(x => x.b.supplier === name), groups = [...bands.map(([, fits]) => own.filter(x => fits(x.age))), own];
      return { c: [name, ...groups.map(g => cents(sum(g.map(x => x.owe))))], d: Object.fromEntries(groups.map((g, i) => [i + 1, () => entries(`${name} · ${[...bands.map(x => x[0]), 'All owed'][i]}`, g.map(x => [x.b, x.owe]))])) };
    });
    const head = ['Vendor', ...bands.map(x => x[0]), 'Total owed'];
    return { head, rows, total: totalRow(head, rows), note: `Owed on ${nice(repTo)}, aged from each due date. The From date is not used.` };
  },
  bills: () => {
    const list = bills.filter(b => inRange(b.day)).sort((a, b) => a.day.localeCompare(b.day));
    const rows = list.map(b => ({ c: [nice(b.day), b.supplier, b.invoice_no, nice(dueDate(b)), cents(b.amount), cents(settled(b)), cents(owing(b)), billStatus(b)], open: describe(b).open }));
    const head = ['Date', 'Vendor', 'Invoice', 'Due', 'Amount', 'Paid', 'Owing', 'Status'];
    return { head, rows, total: ['Total', '', '', '', columnTotal(rows, 4), columnTotal(rows, 5), columnTotal(rows, 6), ''], note: 'Bills dated in these dates. Paid and Owing are as of today.' };
  },
  vpay: () => {
    const rows = suppliers.map(s => {
      const own = paymentsTo(s.name).filter(b => inRange(b.day));
      return { c: [s.name, own.length, cents(sum(own.map(b => b.money_out)))], d: { 2: () => entries(`Payments to ${s.name}`, own.map(b => [b, b.money_out])) } };
    }).filter(r => r.c[1]).sort((a, b) => b.c[2] - a.c[2]);
    const head = ['Vendor', 'Payments', 'Paid'];
    return { head, rows, total: totalRow(head, rows), counts: [1] };
  },
  cheques: () => {
    const on = c => c.revised || c.day;
    const rows = cheques.filter(c => inRange(on(c))).sort((a, b) => on(a).localeCompare(on(b)))
      .map(c => ({ c: [nice(on(c)), c.payee, c.cheque_no || '', c.account || '', cents(c.amount), chequeStatus(c)], open: describe(c).open }));
    const head = ['Date', 'Payee', 'No.', 'Account', 'Amount', 'Status'];
    return { head, rows, total: ['Total', '', '', '', columnTotal(rows, 4), ''], note: 'By cheque date, or the new date if postponed. Choose a later To date to see cheques still to come.' };
  },
  statement: () => {
    const sorted = [...bank].sort((a, b) => a.day.localeCompare(b.day) || a.id - b.id);
    const own = name => sorted.filter(b => b.account === name);
    const opening = a => +a.opening + sum(own(a.name).filter(b => b.day < repFrom).map(b => (+b.money_in || 0) - (+b.money_out || 0)));
    const one = setup.accounts.find(a => a.name === repAccount);
    if (!one) {
      const rows = setup.accounts.map(a => {
        const list = own(a.name).filter(b => inRange(b.day)), inn = sum(list.map(b => b.money_in)), out = sum(list.map(b => b.money_out)), was = opening(a);
        return { c: [a.name, cents(was), cents(inn), cents(out), cents(was + inn - out)], d: {
          2: () => entries(`${a.name} · Money in`, list.filter(b => +b.money_in).map(b => [b, b.money_in])), 3: () => entries(`${a.name} · Money out`, list.filter(b => +b.money_out).map(b => [b, b.money_out])) } };
      });
      const head = ['Account', 'Opening', 'In', 'Out', 'Closing'];
      return { head, rows, total: totalRow(head, rows), note: 'Choose an account above for its full statement.' };
    }
    let run = opening(one);
    const list = own(one.name).filter(b => inRange(b.day));
    const rows = [{ c: [nice(repFrom), 'Opening balance', '', '', '', '', cents(run)], strong: true }, ...list.map(b => {
      run += (+b.money_in || 0) - (+b.money_out || 0);
      return { c: [nice(b.day), b.type || '', b.payee || b.category || '', b.ref || '', b.money_in ? cents(b.money_in) : '', b.money_out ? cents(b.money_out) : '', cents(run)], open: describe(b).open };
    })];
    return { title: `Account statement: ${one.name}`, head: ['Date', 'Type', 'Payee / account', 'Ref', 'In', 'Out', 'Balance'], rows,
      total: ['Closing', '', '', '', cents(sum(list.map(b => b.money_in))), cents(sum(list.map(b => b.money_out))), cents(run)] };
  },
  spend: () => {
    const b = ledger(true), before = b.prior(repFrom);
    const list = Object.keys(b.at(repTo).t.costs).map(c => ({ c, found: b.list(line('cost:' + c), repTo, before) })).map(x => ({ ...x, v: cents(sum(x.found.map(p => p[1]))) })).filter(x => x.v).sort((x, y) => y.v - x.v);
    const all = sum(list.map(x => x.v));
    const rows = list.map(x => ({ c: [x.c, x.v, all ? cents(x.v / all * 100) : 0], d: { 1: () => entries(x.c, x.found) } }));
    return { head: ['Category', 'AED', '% of costs'], rows, total: ['Total', cents(all), rows.length ? 100 : 0], note: 'The same cost figures as Profit and loss. Commission is not included.' };
  },
  types: () => {
    const list = bank.filter(b => inRange(b.day));
    const rows = [...new Set(list.map(b => b.type || 'No type'))].sort().map(name => {
      const own = list.filter(b => (b.type || 'No type') === name), inn = cents(sum(own.map(b => b.money_in))), out = cents(sum(own.map(b => b.money_out)));
      return { c: [name, inn, out, cents(inn - out)], d: { 1: () => entries(`${name} · In`, own.filter(b => +b.money_in).map(b => [b, b.money_in])), 2: () => entries(`${name} · Out`, own.filter(b => +b.money_out).map(b => [b, b.money_out])) } };
    });
    const head = ['Type', 'In', 'Out', 'Net'];
    return { head, rows, total: totalRow(head, rows) };
  },
};
// after builders exists: these add to it
Object.assign(builders, window.WoflMgmt.reports({
  from: () => repFrom, to: () => repTo, ledger, entries, nice, money, dayBefore,
  sales: () => sales, bank: () => bank, budget: () => budget || [], accounts: () => setup.accounts, openingDue: () => +setup.opening?.receivables || 0,
  forecast: () => books.forecast(bookData(), budget || [], today()), wages: () => wageData, petty: () => pettySpent && pettyShares(),
  other: (id, title) => ({ ...builders[id](), title })
}));
// every management report on one page, to read, print or save as PDF, and as one Excel workbook
function fullPack(period) {
  const list = window.WoflMgmt.LIST.map(([id, title]) => ({ title, model: builders[id]() }));
  const excel = async () => {
    await window.woflLoadXlsx();
    const book = XLSX.utils.book_new();
    for (const { title, model } of list) {
      const rows = [[`${title} · ${period}`], model.head, ...model.rows.map(r => r.c), ...(model.total ? [model.total] : [])];
      XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(rows), title.slice(0, 31));
      // the detail behind each drill-down, on its own sheet
      if (title === 'Payroll register' || title === 'Petty cash analysis') {
        const detail = model.rows.flatMap(r => Object.values(r.d || {}).slice(0, 1).flatMap(open => { const m = open(); return [[m.title], m.head, ...m.rows.map(x => x.c), []]; }));
        if (detail.length) XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(detail), `${title} detail`.slice(0, 31));
      }
    }
    const lines = builders.spend().rows.flatMap(r => { const m = r.d[1](); return m.rows.map(x => [m.title, ...x.c]); });
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([['Category', ...builders.spend().rows[0] ? builders.spend().rows[0].d[1]().head : []], ...lines]), 'Cost detail');
    XLSX.writeFile(book, `WOFL-management-pack-${repFrom}-to-${repTo}.xlsx`);
  };
  const panel = h('div', { className: 'over rep', role: 'dialog' }, h('div', {},
    h('div', { className: 'bar noprint' }, h('b', { className: 'big' }, 'Management pack'), h('button', { type: 'button', className: 'main', onclick: () => excel().catch(e => alert(e.message)) }, 'Excel'),
      window.Android ? '' : h('button', { type: 'button', onclick: () => print() }, 'Print / save as PDF'), h('button', { type: 'button', onclick: () => panel.remove() }, 'Close')),
    h('p', { className: 'paper' }, `${setup.company?.name || 'WOFL Finance Desk'} · ${period}`), ...pettyWarning(),
    ...list.flatMap(({ title, model }) => [h('h3', {}, title), model.rows.length ? reportTable(model) : h('p', {}, model.note || 'Nothing in these dates.')])));
  main.querySelector('.over')?.remove();
  main.append(panel);
}

// Export the current calendar year as a planning workbook. This keeps the
// assumptions and the source rows beside the calculated forecast so the file
// can be reviewed or handed off without relying on the app session.
async function exportCurrentYearForecast() {
  await window.woflLoadXlsx();
  const year = today().slice(0, 4), from = `${year}-01-01`, to = `${year}-12-31`;
  const budgetRows = budget || [], planRows = plan || [], bankRows = bank || [], billRows = bills || [], chequeRows = cheques || [];
  const data = { setup: { ...setup, suppliers }, bank: bankRows, bills: billRows, cheques: chequeRows };
  const openingMonth = (setup.opening?.start || '2026-10-01').slice(0, 7);
  const months = Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, '0')}`);
  const asDate = value => /^\d{4}-\d\d-\d\d$/.test(String(value || '')) ? new Date(`${value}T00:00:00`) : value ?? '';
  const clean = value => value == null ? '' : value instanceof Date ? value : typeof value === 'object' ? JSON.stringify(value) : value;
  const moneyHeaders = new Set(['Forecast opening', 'Forecast in', 'Forecast out', 'Forecast closing', 'Live opening', 'Live in', 'Live out', 'Live closing', 'Actual in', 'Actual out', 'Actual closing', 'Lowest live', 'Forecast balance', 'Actual in', 'Actual out', 'Actual balance', 'Live in', 'Live out', 'Live balance', 'Amount', 'Paid', 'Gross', 'Deductions', 'Net', 'Total incl. VAT', 'VAT 5%', 'Excl. VAT']);
  const dateHeaders = new Set(['Date', 'Month', 'Invoice date', 'Due date', 'Revised date', 'Statement date', 'Paid at', 'Period']);
  const lastColumn = count => XLSX.utils.encode_col(Math.max(0, count - 1));
  const styleSheet = (sheet, head, rows) => {
    const ref = XLSX.utils.decode_range(sheet['!ref'] || 'A1:A1'), headerRow = 4, finalRow = ref.e.r + 1;
    sheet['!cols'] = head.map((label, i) => ({ wch: Math.min(42, Math.max(12, String(label).length + 3, ...rows.slice(0, 150).map(r => String(r[i] ?? '').length + 2))) }));
    sheet['!rows'] = [{ hpt: 24 }, { hpt: 20 }, { hpt: 30 }, { hpt: 8 }, { hpt: 22 }];
    sheet['!autofilter'] = { ref: `A${headerRow + 1}:${lastColumn(head.length)}${finalRow}` };
    sheet['!freeze'] = { xSplit: 0, ySplit: headerRow + 1 };
    const primary = { font: { name: 'Museo', sz: 11, bold: true, color: { rgb: 'FFFFFF' } }, fill: { fgColor: { rgb: 'C9293B' } }, alignment: { vertical: 'center' } };
    const title = { font: { name: 'Museo', sz: 14, bold: true, color: { rgb: '291C22' } }, alignment: { vertical: 'center' } };
    const note = { font: { name: 'Museo', sz: 10, italic: true, color: { rgb: '69545C' } }, alignment: { vertical: 'center', wrapText: true } };
    for (const [address, style] of [['A1', title], ['A2', title], ['A3', note]]) if (sheet[address]) sheet[address].s = style;
    for (let c = 0; c < head.length; c++) { const cell = sheet[`${XLSX.utils.encode_col(c)}${headerRow + 1}`]; if (cell) cell.s = primary; }
    for (let c = 0; c < head.length; c++) {
      const key = String(head[c] || ''), letter = XLSX.utils.encode_col(c);
      for (let r = headerRow + 1; r <= finalRow; r++) {
        const cell = sheet[`${letter}${r}`];
        if (!cell) continue;
        if (moneyHeaders.has(key) || /amount|balance|in$|out$|closing|opening|total|paid|gross|deduction|net|vat|price|cost/i.test(key)) cell.z = '#,##0.00;[Red]-#,##0.00';
        if (dateHeaders.has(key) && cell.v instanceof Date) cell.z = 'dd-mmm-yyyy';
      }
    }
  };
  const append = (book, name, head, rawRows, note = '') => {
    const rows = rawRows.map(row => row.map(clean));
    const body = [['WOFL Finance Desk'], [`${name} · ${year}`], [note || 'Prepared from the current Finance Desk planning data.'], [], head, ...rows];
    const sheet = XLSX.utils.aoa_to_sheet(body);
    sheet['!merges'] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: Math.max(0, head.length - 1) } }, { s: { r: 1, c: 0 }, e: { r: 1, c: Math.max(0, head.length - 1) } }, { s: { r: 2, c: 0 }, e: { r: 2, c: Math.max(0, head.length - 1) } }];
    styleSheet(sheet, head, rows);
    XLSX.utils.book_append_sheet(book, sheet, name.slice(0, 31));
  };
  const flatten = (value, path = '', out = []) => {
    if (value && typeof value === 'object' && !Array.isArray(value)) Object.entries(value).forEach(([key, item]) => flatten(item, path ? `${path}.${key}` : key, out));
    else if (Array.isArray(value)) value.forEach((item, i) => flatten(item, `${path}[${i + 1}]`, out));
    else out.push([path, value]);
    return out;
  };
  const book = XLSX.utils.book_new();
  append(book, 'Read me', ['Topic', 'Details'], [
    ['Workbook', `WOFL current-year forecast for ${year}`],
    ['Forecast', 'Forecast columns use the saved budget, weekday sales weights, scheduled planned movements and pending cheques.'],
    ['Live', 'Live columns use bank-to-date values and expected future movements after today.'],
    ['Actual', 'Actual values remain blank for future dates and populate as bank activity is entered.'],
    ['Assumptions', 'The Assumptions sheet is a snapshot of the planning inputs used for this export.'],
    ['Source rows', 'Budget, planned movements, sales, banking, cheques, bills and payroll are included for traceability.']
  ]);
  append(book, 'Assumptions', ['Path', 'Value'], [
    ...flatten(setup.company || {}, 'company'),
    ...flatten(setup.opening || {}, 'opening'),
    ...flatten(setup.assumptions || {}, 'planning assumptions'),
    ...flatten(setup.channels || [], 'sales channels'),
    ...flatten(setup.weights || [], 'weekday weights'),
    ...flatten(setup.branches || [], 'branches'),
    ...flatten(setup.accounts || [], 'accounts'),
    ...flatten(setup.types || [], 'bank entry types'),
    ...flatten(setup.sites || [], 'sites')
  ]);
  const monthly = [], daily = [];
  for (const m of months) {
    if (m < openingMonth) {
      monthly.push([m, 'Before opening period', '', '', '', '', '', '', '', '', '', '', '']);
      continue;
    }
    const r = books.monthly(data, planRows, budgetRows, m, today()), days = r.days || [];
    const planIn = x => x.sales + x.other, planOut = x => x.sched + x.chq + x.fee;
    const moneyIn = x => x.receipts + x.otherIn + x.expSales - x.expFee + x.expIn, moneyOut = x => x.paid + x.paidChq + x.dueSched + x.dueChq;
    const lowest = days.reduce((low, x) => !low || x.live < low.live ? x : low, null);
    monthly.push([m, r.forecast.opening, r.forecast.inflows, r.forecast.outflows, r.forecast.closing, r.live.opening, r.live.inflows, r.live.outflows, r.live.closing,
      r.actual.inflows, r.actual.outflows, r.actual.closing, lowest?.live ?? '']);
    days.forEach(x => daily.push([x.day, new Date(`${x.day}T00:00:00`).toLocaleDateString('en-GB', { weekday: 'short' }), planIn(x), planOut(x), x.forecast,
      x.actual === null ? '' : x.receipts + x.otherIn, x.actual === null ? '' : x.paid + x.paidChq, x.actual ?? '', moneyIn(x), moneyOut(x), x.live,
      [...x.planned.map(p => `${p.payee} · AED ${money(p.amount)}`), ...x.cheques.map(c => `Cheque ${c.payee} · AED ${money(c.amount)}`)].join(' | ')]));
  }
  append(book, 'Monthly forecast', ['Month', 'Forecast opening', 'Forecast in', 'Forecast out', 'Forecast closing', 'Live opening', 'Live in', 'Live out', 'Live closing', 'Actual in', 'Actual out', 'Actual closing', 'Lowest live'], monthly.map(row => [asDate(row[0]), ...row.slice(1)]));
  append(book, 'Daily cash calendar', ['Date', 'Day', 'Forecast in', 'Forecast out', 'Forecast balance', 'Actual in', 'Actual out', 'Actual balance', 'Live in', 'Live out', 'Live balance', 'Planned movements'], daily.map(row => [asDate(row[0]), ...row.slice(1)]));
  append(book, 'Budget detail', ['Month', 'Budget line', 'Amount'], budgetRows.filter(x => x.day >= from && x.day <= to).sort((a, b) => a.day.localeCompare(b.day) || a.line.localeCompare(b.line)).map(x => [asDate(x.day), x.line, x.amount]));
  append(book, 'Planned movements', ['Date', 'Kind', 'Payee', 'Amount', 'Status', 'Category', 'Site', 'Reference', 'Notes'], planRows.filter(x => x.day >= from && x.day <= to).sort((a, b) => a.day.localeCompare(b.day)).map(x => [asDate(x.day), x.kind, x.payee, x.amount, x.status, x.category, x.site, x.ref, x.notes]));
  const channels = (setup.channels || []).map(c => c.name), salesHead = ['Date', 'Branch', ...channels, 'Total incl. VAT', 'Deposit reference', 'Notes'];
  append(book, 'Sales', salesHead, sales.filter(x => x.day >= from && x.day <= to).map(x => [asDate(x.day), x.branch, ...channels.map(c => +(x.amounts?.[c] || 0)), gross(x), x.deposit_ref, x.notes]));
  append(book, 'Banking', ['Date', 'Account', 'Type', 'Payee', 'Money in', 'Money out', 'Reference', 'Statement date', 'Notes'], bankRows.filter(x => x.day >= from && x.day <= to).map(x => [asDate(x.day), x.account, x.type, x.payee, x.money_in, x.money_out, x.ref, asDate(x.stmt_date), x.notes]));
  append(book, 'Cheques', ['Date', 'Revised date', 'Payee', 'Amount', 'Status', 'Cheque number', 'Bill references', 'Notes'], chequeRows.filter(x => (x.revised || x.day || '').slice(0, 4) === year).map(x => [asDate(x.day), asDate(x.revised), x.payee, x.amount, x.status, x.cheque_no, x.bill_refs, x.notes]));
  append(book, 'Bills', ['Invoice date', 'Due date', 'Supplier', 'Invoice', 'Amount', 'Paid', 'Notes'], billRows.filter(x => (x.day || '').slice(0, 4) === year || (x.due || '').slice(0, 4) === year).map(x => [asDate(x.day), asDate(x.due), x.supplier, x.invoice_no, x.amount, settled(x), x.notes]));
  if (wageData) append(book, 'Payroll', ['Period', 'Employee', 'Code', 'Branch', 'Gross', 'Deductions', 'Net', 'Paid at'], (wageData.slips || []).filter(x => (x.period || '').slice(0, 4) === year).map(x => [x.period, x.employee_name, x.employee_code, x.branch, x.gross, x.total_deductions, x.net, asDate(x.paid_at)]));
  book.Props = { Title: `WOFL current-year forecast ${year}`, Subject: 'Planning forecast and source traceability', Author: 'WOFL Finance Desk' };
  const bytes = XLSX.write(book, { bookType: 'xlsx', type: 'array', compression: true, cellStyles: true });
  const link = document.createElement('a'); link.href = URL.createObjectURL(new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })); link.download = `WOFL-current-year-forecast-${year}.xlsx`; link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1500);
}

// commission as the accounts count it: the aggregator statement if there is one, otherwise the channel rate
const feeFor = (s, channel) => {
  const st = (statements || []).find(x => x.day === s.day && x.branch === s.branch && x.channel === channel);
  return st ? (+st.commission || 0) + (+st.other || 0) : (+s.amounts[channel] || 0) * (+setup.channels.find(c => c.name === channel)?.rate || 0);
};
const feeOf = s => sum(Object.keys(s.amounts).map(c => feeFor(s, c)));

const shown = (v, model, i) => typeof v !== 'number' ? v : (model.counts || []).includes(i) ? String(v) : money(v);
function exportModel(model, title, period) {
  return { brand: 'WOFL Finance Desk', title: `${title} · ${period}`, name: `${title} ${repFrom} to ${repTo}`.replace(/[^\p{L}\p{N} ._-]+/gu, ' ').replace(/\s+/g, ' '),
    head: model.head, rows: model.rows.map(r => r.c), total: model.total, counts: model.counts };
}
// Sales and VAT reports. Every sales amount includes 5% VAT.
const salesIn = () => sales.filter(s => inRange(s.day));
const salesFigures = list => { const total = cents(sum(list.map(gross))), fee = cents(sum(list.map(feeOf))); return [total, vatOf(total), exVat(total), fee, cents(total - fee)]; };
const SALES_HEAD = ['Sales incl. VAT', 'Output VAT', 'Sales excl. VAT', 'Commission', 'Net receivable'];
const salesReportBranchMatch = value => {
  if (!repBranch) return true;
  const branch = (erpCore.branches || []).find(x => String(x.id) === String(repBranch));
  return !!branch && [branch.name, branch.code, branch.id].some(v => same(v, value));
};
const reportMonths = (from, to) => {
  const out = [];
  let cursor = `${from.slice(0, 7)}-01`, end = `${to.slice(0, 7)}-01`;
  while (cursor <= end) {
    out.push(cursor.slice(0, 7));
    const d = new Date(Date.UTC(+cursor.slice(0, 4), +cursor.slice(5, 7), 1));
    cursor = d.toISOString().slice(0, 7) + '-01';
  }
  return out;
};
// purchases with their VAT: Cash Desk bills and credit notes, posted ERP bills not already among them, petty cash
function purchaseVat() {
  const supplier = name => (suppliers || []).find(s => s.name === name), out = [];
  const add = (day, source, ref, name, trn, total, vat) => out.push({ day, source, ref: ref || '', name: name || '', trn: trn || '', total: cents(total), vat: vat == null ? 0 : cents(vat), none: vat == null });
  const ofBill = new Map((bills || []).map(b => [b.invoice_no, { ...b, amount: b.gross ?? b.amount }]));
  for (const b of ofBill.values()) add(b.day, 'Bill', b.invoice_no, b.supplier, supplier(b.supplier)?.trn, b.amount, books.billVat(b));
  for (const c of credits || []) {
    const b = ofBill.get(c.credit_of), vat = b && books.billVat(b);
    add(c.day, 'Credit note', c.invoice_no, c.supplier, supplier(c.supplier)?.trn, c.amount, vat == null ? null : vat * c.amount / b.amount);
  }
  for (const b of erpProcurement.bills || []) {
    if (b.status !== 'posted' || ofBill.has(b.invoice_no)) continue;
    const v = (suppliers || []).find(s => String(s.id) === String(b.vendor_id));
    add(b.invoice_date, 'ERP bill', b.invoice_no, v?.name, v?.trn, procurementBillGross(b), procurementBillVat(b));
  }
  for (const t of pettySpent || []) add(t.txn_date, 'Petty cash', t.invoice_number, t.notes || t.employee_name, '', +t.amount, +t.vat_amount ? +t.vat_amount : null);
  return out.filter(x => inRange(x.day)).sort((a, b) => a.day.localeCompare(b.day));
}
const missingSources = () => [pettySpent ? '' : 'Petty cash is not loaded, so it is left out.', erpProcurement.loaded ? '' : 'ERP procurement bills are not loaded, so they are left out.'].filter(Boolean).join(' ');
const ledgerLines = () => (erpJournal.entries || []).filter(e => e.status === 'posted' && inRange(e.entry_date)).flatMap(e => (erpJournal.lines || []).filter(l => l.journal_entry_id === e.id));
Object.assign(builders, {
  unbilled: () => {
    const head = ['Date', 'Account', 'Payee', 'Category', 'Reference', 'Amount'];
    const rows = books(bookData(), repTo).unbilled.filter(x => inRange(x.b.day)).sort((a, b) => a.b.day.localeCompare(b.b.day))
      .map(x => ({ c: [nice(x.b.day), x.b.account, x.b.payee || '', x.cat, x.b.ref || '', cents(x.amount)] }));
    return { head, rows, total: totalRow(head, rows, 5), note: 'Bank payments counted as a cost with no bill behind them. Enter the bill and put its invoice number in the payment reference.' };
  },
  smonth: () => {
    const list = salesIn(), head = ['Month', 'Branch', ...SALES_HEAD];
    const rows = [...new Set(list.map(s => s.day.slice(0, 7) + '|' + s.branch))].sort().map(k => {
      const own = list.filter(s => s.day.slice(0, 7) + '|' + s.branch === k), [month, branch] = k.split('|');
      return { c: [month, branch, ...salesFigures(own)], d: { 2: () => entries(`Sales · ${branch} · ${month}`, own.map(s => [s, gross(s)])) } };
    });
    return { head, rows, total: totalRow(head, rows, 2) };
  },
  scompare: () => {
    const activePlan = selectedForecastPlan(), forecastRows = budgetForForecastPlan(activePlan).filter(row => row.line === 'Sales');
    const actualRows = sales.filter(s => inRange(s.day) && salesReportBranchMatch(s.branch));
    const months = [...new Set([...reportMonths(repFrom, repTo), ...forecastRows.map(row => String(row.day || '').slice(0, 7)).filter(Boolean)])]
      .filter(m => m >= repFrom.slice(0, 7) && m <= repTo.slice(0, 7)).sort();
    const head = ['Month', 'Forecast sales', 'Actual sales', 'Variance', 'Achievement %'];
    const rows = months.map(month => {
      const forecast = cents(sum(forecastRows.filter(row => String(row.day || '').startsWith(month)).map(row => row.amount)));
      const own = actualRows.filter(s => s.day.startsWith(month));
      const actual = cents(sum(own.map(gross))), variance = cents(actual - forecast);
      const achievement = forecast ? `${cents(actual / forecast * 100)}%` : '—';
      return { c: [monthName(month), forecast, actual, variance, achievement], d: { 2: () => entries(`Actual sales · ${month}`, own.map(s => [s, gross(s)])) } };
    });
    const forecastTotal = columnTotal(rows, 1), actualTotal = columnTotal(rows, 2);
    const achievementTotal = forecastTotal ? `${cents(actualTotal / forecastTotal * 100)}%` : '—';
    const planLabel = activePlan ? (activePlan.name || `${activePlan.year} Forecast`) : 'No active forecast plan';
    return { head, rows, total: ['Total', forecastTotal, actualTotal, cents(actualTotal - forecastTotal), achievementTotal], counts: [4],
      note: `Actual sales are gross sales incl. VAT for the selected dates${repBranch ? ' and branch' : ''}. Forecast sales come from the active Planning plan: ${planLabel}; forecast values are company-wide because the budget is not branch-split. Variance is actual less forecast; a positive value is above plan.${forecastRows.length ? '' : ' No Sales budget rows were found in this plan for the selected period.'}` };
  },
  sreg: () => {
    const head = ['Date', 'Branch', 'Deposit ref', ...SALES_HEAD];
    const rows = salesIn().sort((a, b) => a.day.localeCompare(b.day) || a.branch.localeCompare(b.branch))
      .map(s => ({ c: [nice(s.day), s.branch, s.deposit_ref || '', ...salesFigures([s])], open: () => { tab = 'Sales'; draw(s); } }));
    return { head, rows, total: totalRow(head, rows, 3) };
  },
  sacct: () => {
    const list = salesIn(), lines = ledgerLines(), head = ['Channel', 'ERP revenue account', 'Sales excl. VAT', 'Posted in ERP', 'Difference'];
    const rows = [...new Set(list.flatMap(s => Object.keys(s.amounts)))].sort().map(name => {
      const account = (erpLedger.accounts || []).find(a => a.source_category === `LEGACY:sales-revenue:${name}`);
      const total = exVat(cents(sum(list.map(s => s.amounts[name])))), posted = account ? cents(sum(lines.filter(l => l.account_id === account.id).map(l => (+l.credit || 0) - (+l.debit || 0)))) : 0;
      return { c: [name, account ? `${account.code} · ${account.name}` : 'No account mapped', total, posted, cents(total - posted)] };
    }).filter(r => r.c[2] || r.c[3]);
    return { head, rows, total: totalRow(head, rows, 2), note: erpJournal.loaded ? 'Revenue is compared excluding VAT after app51.sql moves output VAT to ERP-220000.' : 'The ERP journal register is not loaded, so posted amounts show as zero.' };
  },
  vret: () => {
    const [total, output, net] = salesFigures(salesIn()), buys = purchaseVat().filter(x => !x.none);
    const spend = cents(sum(buys.map(x => x.total - x.vat))), input = cents(sum(buys.map(x => x.vat)));
    const rows = [['1b', 'Standard rated supplies in Dubai', net, output], ['8', 'Total sales and output tax', net, output],
      ['9', 'Standard rated expenses', spend, input], ['11', 'Total expenses and recoverable tax', spend, input],
      ['14', output >= input ? 'Net VAT payable' : 'Net VAT refundable', '', cents(output - input)]].map((c, i) => ({ c, strong: i === 4 }));
    return { head: ['Box', 'Description', 'Amount excl. VAT', 'VAT'], rows, note: `Working paper, not a filed return. Treats all sales (${money(total)}) as Dubai standard rated. Excludes commission VAT, bank charges, reverse charge, imports and adjustments: check those and the tax invoices before filing. ${missingSources()}` };
  },
  vin: () => {
    const list = purchaseVat(), head = ['Date', 'Source', 'Invoice', 'Supplier / detail', 'TRN', 'Total', 'VAT', 'Check'];
    const seen = list.reduce((m, x) => x.ref ? m.set(x.ref, (m.get(x.ref) || 0) + 1) : m, new Map());
    const rows = list.map(x => ({ c: [nice(x.day), x.source, x.ref, x.name, x.trn, x.total, x.vat,
      [x.none ? 'No VAT recorded' : '', x.vat && !x.trn ? 'No TRN' : '', seen.get(x.ref) > 1 ? 'Invoice number repeats' : ''].filter(Boolean).join(', ')] }));
    return { head, rows, total: ['Total', '', '', '', '', columnTotal(rows, 5), columnTotal(rows, 6), ''], note: missingSources() };
  },
  vsup: () => {
    const list = purchaseVat().filter(x => x.source !== 'Petty cash'), head = ['Supplier', 'TRN', 'Total', 'VAT', 'Excl. VAT'];
    const rows = [...new Set(list.map(x => x.name))].map(name => {
      const own = list.filter(x => x.name === name), total = cents(sum(own.map(x => x.total))), vat = cents(sum(own.map(x => x.vat)));
      return { c: [name, own[0].trn, total, vat, cents(total - vat)] };
    }).sort((a, b) => b.c[3] - a.c[3]);
    return { head, rows, total: totalRow(head, rows, 2), note: 'Petty cash is listed in the input VAT register.' };
  },
  vledger: () => {
    const inputAccount = (erpLedger.accounts || []).find(a => a.code === 'ERP-117000'), outputAccount = (erpLedger.accounts || []).find(a => a.code === 'ERP-220000');
    const postedInput = cents(sum(ledgerLines().filter(l => inputAccount && l.account_id === inputAccount.id).map(l => (+l.debit || 0) - (+l.credit || 0))));
    const postedOutput = cents(sum(ledgerLines().filter(l => outputAccount && l.account_id === outputAccount.id).map(l => (+l.credit || 0) - (+l.debit || 0))));
    const input = cents(sum(purchaseVat().map(x => x.vat))), output = salesFigures(salesIn())[1];
    const rows = [['Input VAT', 'ERP-117000 Input VAT Recoverable', input, postedInput, cents(input - postedInput)], ['Output VAT', 'ERP-220000 Output VAT Payable', output, postedOutput, cents(output - postedOutput)]].map(c => ({ c }));
    return { head: ['Tax', 'ERP account', 'Per Cash Desk', 'Posted in ERP', 'Difference'], rows, note: `${erpJournal.loaded ? '' : 'The ERP journal register is not loaded. '}${missingSources()}` };
  },
});

const reportViews = new WeakMap();
function reportTable(model) {
  const numeric = model.head.map((_, i) => model.rows.some(r => typeof r.c[i] === 'number'));
  const cell = (v, i, content) => h('td', { className: (numeric[i] ? 'n' : '') + (i ? '' : ' first') }, content ?? shown(v, model, i));
  let query = '', sort = 0, descending = false;
  const search = h('input', { type: 'search', placeholder: 'Filter report rows…', ariaLabel: 'Filter report rows' });
  const sortBy = h('select', { ariaLabel: 'Sort report rows' }, model.head.map((t, i) => new Option(`Sort by ${t}`, String(i))));
  const direction = h('button', { type: 'button' }, 'Ascending'), count = h('span', { className: 'table-count' }), body = h('div');
  const textFor = r => r.c.map(v => String(v ?? '')).join(' ').toLowerCase();
  const compare = (a, b) => {
    const av = a.c[sort], bv = b.c[sort];
    if (typeof av === 'number' && typeof bv === 'number') return av - bv;
    return String(av ?? '').localeCompare(String(bv ?? ''), undefined, { numeric: true, sensitivity: 'base' });
  };
  const render = () => {
    const rows = model.rows.filter(r => !query || textFor(r).includes(query));
    rows.sort((a, b) => (descending ? -1 : 1) * compare(a, b));
    reportViews.set(model, rows.slice());
    count.textContent = `${rows.length} of ${model.rows.length}`;
    const foot = model.total ? h('tfoot', {}, h('tr', {}, model.total.map((v, i) => cell(v, i)))) : '';
    const reportGrid = h('table', {},
      h('thead', {}, h('tr', {}, model.head.map((t, i) => h('th', { className: (numeric[i] ? 'n' : '') + (i ? '' : ' first') }, t)))),
      h('tbody', {}, rows.map(r => {
        const tr = h('tr', { className: r.strong ? 'strong' : '' }, r.c.map((v, i) => {
          const td = cell(v, i, r.d?.[i] && v ? h('button', { type: 'button', className: 'link', onclick: () => drillInto(r.d[i]()) }, shown(v, model, i)) : null);
          td.setAttribute('data-label', model.head[i]); return td;
        }));
        if (r.open) { tr.tabIndex = 0; tr.onclick = r.open; tr.onkeydown = e => { if (e.key === 'Enter' && e.target === tr) r.open(); }; }
        return tr;
      })), foot);
    body.replaceChildren(h('div', { className: 'scroll' }, reportGrid));
  };
  search.oninput = () => { query = search.value.trim().toLowerCase(); render(); };
  sortBy.onchange = () => { sort = +sortBy.value; render(); };
  direction.onclick = () => { descending = !descending; direction.textContent = descending ? 'Descending' : 'Ascending'; render(); };
  render();
  return h('div', { className: 'card report-table' }, h('div', { className: 'table-tools' }, search, sortBy, direction, count), body);
}
const tools = (model, title, period) => {
  const bar = h('div', { className: 'bar' });
  const rows = () => reportViews.get(model) || model.rows;
  window.woflExportButtons(bar, () => exportModel({ ...model, rows: rows() }, title, period), !rows().length);
  // the Android app has no print window; its PDF button does that job
  if (!window.Android) bar.append(h('button', { type: 'button', onclick: () => print() }, 'Print'));
  return bar;
};
function drillInto(model) {
  const period = `${nice(repFrom)} to ${nice(repTo)}`;
  const panel = h('div', { className: 'over rep', role: 'dialog' }, h('div', {},
    h('div', { className: 'bar' }, h('b', { className: 'big' }, model.title), h('button', { type: 'button', className: 'filters', onclick: () => panel.remove() }, 'Close')),
    tools(model, model.title, period),
    model.head[3] !== 'AED' || !model.total ? (model.note ? h('p', {}, model.note) : '') : h('p', {}, `${model.rows.length} ${model.rows.length === 1 ? 'entry' : 'entries'} · total ${money(model.total[3])}. Tap an entry to open it.`),
    reportTable(model)));
  main.querySelector('.over')?.remove();
  main.append(panel);
}

// Cash Calendar's live position rolled up by month. This intentionally calls
// the same books.monthly() engine as the Monthly screen so the report never
// drifts from the operational calendar.
function cashflowSituationReport() {
  const activePlan = selectedForecastPlan(), calendarSetup = setupForForecastPlan(activePlan), budgetRows = budgetForForecastPlan(activePlan), planRows = plan || [];
  const horizon = [today(), ...planMonths(activePlan), ...budgetRows.map(x => String(x.day || '').slice(0, 7)), ...planRows.map(x => String(x.day || '').slice(0, 7)),
    ...bank.map(x => String(x.day || '').slice(0, 7)), ...sales.map(x => String(x.day || '').slice(0, 7)), ...(bills || []).map(x => String(x.day || '').slice(0, 7)), ...(cheques || []).map(x => String(x.day || '').slice(0, 7))].filter(x => /^\d{4}-\d{2}$/.test(x));
  const start = String(calendarSetup.opening?.start || setup.opening?.start || `${today().slice(0, 4)}-01-01`).slice(0, 7), end = horizon.sort().at(-1) || start;
  const months = [];
  for (let m = start; m <= end; m = new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7), 1)).toISOString().slice(0, 7)) {
    months.push(m);
    if (m === end) break;
  }
  const data = { setup: { ...calendarSetup, suppliers }, bank, bills: bills || [], cheques: cheques || [] };
  const rows = months.map(m => {
    const result = books.monthly(data, planRows, budgetRows, m, today()), live = result.live, actual = result.actual;
    const expectedIn = cents(live.inflows - actual.inflows), expectedOut = cents(live.outflows - actual.outflows), low = cents(Math.min(...result.days.map(x => x.live)));
    const state = low < -0.005 ? 'Below zero' : m === today().slice(0, 7) ? 'Current month' : m < today().slice(0, 7) ? 'Actual' : 'Projected';
    return { month: m, result, c: [monthName(m), cents(live.opening), cents(actual.inflows), cents(actual.outflows), expectedIn, expectedOut, cents(live.closing), low, state], strong: state === 'Below zero', open: () => { tab = 'Monthly'; month = m; dayPick = ''; draw(); } };
  });
  const head = ['Month', 'Opening', 'Actual in', 'Actual out', 'Expected in', 'Expected out', 'Live closing', 'Lowest live', 'Status'];
  return { head, rows, total: ['Total / end', '', columnTotal(rows, 2), columnTotal(rows, 3), columnTotal(rows, 4), columnTotal(rows, 5), rows.length ? rows.at(-1).c[6] : 0, rows.length ? Math.min(...rows.map(x => x.c[7])) : 0, ''], counts: [1, 2, 3, 4, 5, 6, 7], note: `Live view from the Cash Calendar for ${monthName(start)} through ${monthName(end)}. Actual values are bank-to-date; expected values are planned movements after today. Forecast plan: ${activePlan?.name || 'Current plan'}.`, activePlan, start, end };
}

function cashflowSituationScreen(reportPicker) {
  const model = cashflowSituationReport(), planList = forecastPlans(), active = model.activePlan;
  const [pl, planPick] = field('Forecast plan', '', planList.map(p => [p.id, `${p.name || `${p.year} Forecast`} · ${planMonths(p).length} months`]));
  planPick.value = active?.id || '';
  planPick.onchange = () => { forecastPlanId = planPick.value; draw(); };
  const liveNow = model.rows.find(x => x.month === today().slice(0, 7)) || model.rows.at(-1), risk = model.rows.filter(x => x.c[7] < -0.005).length;
  const period = `${monthName(model.start)} to ${monthName(model.end)}`;
  const monthCard = row => h('article', { className: `cashflow-month-card${row.strong ? ' risk' : ''}`, role: 'listitem' },
    h('div', { className: 'cashflow-month-head' }, h('div', {}, h('span', { className: 'eyebrow' }, 'CASH CALENDAR'), h('h3', {}, monthName(row.month))), h('span', { className: `status-badge ${row.strong ? 'warn' : row.c[8] === 'Current month' ? 'good' : 'muted'}` }, row.c[8])),
    h('dl', {}, [['Opening balance', row.c[1]], ['Actual in', row.c[2]], ['Actual out', row.c[3]], ['Expected in', row.c[4]], ['Expected out', row.c[5]], ['Live closing', row.c[6]], ['Lowest live', row.c[7]]].map(([label, value]) => h('div', {}, h('dt', {}, label), h('dd', { className: label.includes('Lowest') && value < 0 ? 'neg' : '' }, money(value))))),
    h('button', { type: 'button', className: 'main cashflow-month-open', onclick: row.open }, 'Open in Cash Calendar'));
  const hero = workspaceHero('CASHFLOW CONTROL', 'Cashflow Situation', 'A month-by-month live view of the Cash Calendar: bank-to-date actuals plus expected movements, with the lowest projected balance highlighted.', [
    ['Live closing', liveNow ? money(liveNow.c[6]) : money(0), liveNow?.c[8] === 'Below zero' ? 'warn' : 'good'],
    ['Lowest live', liveNow ? money(Math.min(...model.rows.map(x => x.c[7]))) : money(0), risk ? 'warn' : 'good'],
    ['Months at risk', String(risk), risk ? 'warn' : 'good']
  ]);
  const board = model.rows.length ? h('div', { className: 'cashflow-situation-board', role: 'list', 'aria-label': 'Cashflow Situation by month' }, model.rows.map(monthCard)) : h('p', {}, 'No Cash Calendar months are available yet. Open Planning or Cash Calendar to create a forecast plan.');
  const detail = model.rows.length ? h('details', { className: 'cashflow-situation-detail' }, h('summary', {}, 'Open sortable detailed table'), reportTable(model)) : '';
  return [h('div', { className: 'report cashflow-situation' }, hero, h('div', { className: 'card grid filters cashflow-situation-filters' }, reportPicker.closest('label'), pl), h('p', { className: 'paper' }, `${setup.company?.name || 'WOFL Finance Desk'} · ${period}`), tools(model, 'Cashflow Situation', period), h('p', { className: 'cashflow-situation-note' }, model.note), board, detail)];
}

function reportsScreen() {
  const now = today(), month = now.slice(0, 7), last = dayBefore(month + '-01').slice(0, 7), quarter = `${now.slice(0, 4)}-${String(Math.floor((+now.slice(5, 7) - 1) / 3) * 3 + 1).padStart(2, '0')}`;
  const ranges = { 'This month': [month + '-01', now], 'Last month': [last + '-01', monthEnd(last)], 'This quarter': [quarter + '-01', now], 'Last quarter': (() => { const end = dayBefore(quarter + '-01'), m = +end.slice(5, 7); return [`${end.slice(0, 4)}-${String(m - 2).padStart(2, '0')}-01`, end]; })(), 'This year': [now.slice(0, 4) + '-01-01', now],
    'All entries': [[setup.opening?.start || '2026-10-01', sales[0]?.day, bank[0]?.day].filter(Boolean).sort()[0], now] };
  if (!repFrom) [repFrom, repTo] = ranges['This month'];
  const [rl, pick] = field('Report', '', []);
  for (const [group, list] of REPORTS) pick.append(h('optgroup', { label: group }, list.filter(x => x[0] !== 'branch' || tracking()).map(([id, name]) => new Option(name, id))));
  if (repId === 'branch' && !tracking()) repId = 'pl';
  pick.value = repId; pick.onchange = () => { repId = pick.value; draw(); };
  const [pl, preset] = field('Period', '', ['Chosen dates', ...Object.keys(ranges)]);
  preset.value = Object.keys(ranges).find(k => ranges[k][0] === repFrom && ranges[k][1] === repTo) || 'Chosen dates';
  preset.onchange = () => { if (ranges[preset.value]) { [repFrom, repTo] = ranges[preset.value]; draw(); } };
  const [fl, from] = field('From', 'date'), [tl, to] = field('To', 'date');
  from.value = repFrom; to.value = repTo;
  from.onchange = to.onchange = () => { if (from.value && to.value) { repFrom = from.value; repTo = to.value; draw(); } };
  const filters = [rl, pl, fl, tl];
  if (repId === 'statement') {
    const [al, account] = field('Account', '', []);
    account.add(new Option('All accounts', ''));
    for (const a of setup.accounts) account.add(new Option(a.name, a.name));
    account.value = repAccount; account.onchange = () => { repAccount = account.value; draw(); };
    filters.push(al);
  }
  if (['scompare', 'erppnl', 'erpbranch', 'erpap', 'erpprocvendor', 'erpprocitem', 'erpprocaccount', 'erpprocpo', 'erpprocpayables'].includes(repId)) {
    const [bl, branch] = field('Branch', '', []);
    branch.add(new Option('All branches', ''));
    for (const b of erpCore.branches.filter(x => x.active)) branch.add(new Option(b.name, b.id));
    branch.value = repBranch; branch.onchange = () => { repBranch = branch.value; draw(); };
    filters.push(bl);
  }
  if (['core', 'ledger', 'journal', 'finAlloc', 'procurement'].some(module => moduleLoading.has(module))) return [moduleBusy('ERP reporting')];
  if (repId === 'cashlive') return cashflowSituationScreen(pick);
  const top = h('div', { className: 'card grid filters' }, filters);
  const title = REPORTS.flatMap(g => g[1]).find(x => x[0] === repId)[1];
  if (repFrom > repTo) return [top, h('p', { className: 'msg' }, 'The From date is after the To date.')];
  // ten years of monthly columns is the most a statement can sensibly show
  if (['pl', 'bs', 'cf'].includes(repId) && Date.parse(repTo) - Date.parse(repFrom) > 3660 * 864e5) return [top, h('p', { className: 'msg' }, 'Choose a shorter period.')];
  const model = builders[repId](), heading = model.title || title, period = `${nice(repFrom)} to ${nice(repTo)}`;
  const hero = workspaceHero('REPORTING CONTROL', heading, 'Filter, sort, drill into, and export the selected report without leaving the reporting workspace.', [
    ['Rows', String(model.rows.length)], ['Period', period], ['Branch', repBranch ? (erpCore.branches.find(b => String(b.id) === String(repBranch))?.name || 'Selected') : 'All branches']
  ]);
  return [h('div', { className: 'report' }, hero, top, h('p', { className: 'paper' }, `${setup.company?.name || 'WOFL Finance Desk'} · ${period}`),
    ...(['pl', 'bs', 'cf', 'branch'].includes(repId) ? pettyWarning() : []),
    tools(model, heading, period), window.WoflMgmt.LIST.some(x => x[0] === repId) ? h('div', { className: 'bar' }, h('button', { type: 'button', className: 'main', onclick: () => fullPack(period) }, 'Full management pack')) : '', model.note ? h('p', {}, model.note) : '',
    model.rows.length ? reportTable(model) : h('p', {}, 'Nothing in these dates.'))];
}

// side panel: remembered on this device; on a phone it starts closed and closes after a choice
const phone = () => window.matchMedia?.('(max-width:700px)').matches;
let side;
try { side = localStorage.getItem('wofl-cashdesk-side'); } catch (_) {}
document.body.classList.toggle('side', !phone() && side !== 'hidden');
const menu = h('button', { id: 'menu', type: 'button', textContent: '☰ Menu', onclick: () => {
  const open = document.body.classList.toggle('side');
  menu.setAttribute('aria-expanded', open);
  if (!phone()) try { localStorage.setItem('wofl-cashdesk-side', open ? 'shown' : 'hidden'); } catch (_) {}
} });
menu.setAttribute('aria-expanded', document.body.classList.contains('side'));

addEventListener('keydown', e => { if (e.key === 'Escape' && main.querySelector('.over')) draw(); });
function healthCheck(forecastSetup = setup, forecastBudget = budget || [], forecastPlan = plan || []) {
  const data = { setup: { ...forecastSetup, suppliers }, bank, bills, cheques }, copy = setup.monthly_baseline, result = h('div', {});
  const items = books.health({ setup: forecastSetup, suppliers, plan: forecastPlan, budget: forecastBudget });
  const fix = x => h('button', { type: 'button', onclick: () => {
    if (x.area === 'Vendor') { tab = 'Procurement'; procVendorId = String(x.row?.id || ''); mode = ''; draw(x.row); }
    else if (x.area === 'Planned payment') { tab = 'Monthly'; month = x.row.day.slice(0, 7); dayPick = x.row.day; draw(x.row); }
    else { planView = 'Settings'; if (x.area === 'Budget line') planOpen.add('Budget lines'); draw(); }
  } }, 'Fix');
  const keep = async () => {
    if (copy && !confirm('Replace the saved copy?')) return;
    try { await saveSetup('monthly_baseline', books.snapshot(data, plan || [], budget, today())); await reload(); draw(); }
    catch (e) { result.replaceChildren(h('p', { className: 'msg' }, e.message)); }
  };
  const check = () => {
    const moved = books.compare(copy, books.snapshot(data, plan || [], budget, copy.today));
    result.replaceChildren(moved.length ? table([['Month', r => monthName(r.month)], ['Days changed', r => r.days, 1], ['Forecast moved', r => money(r.forecast), 1], ['Live moved', r => money(r.live), 1]], moved)
      : h('p', {}, 'No difference. Every Monthly figure matches the saved copy.'));
  };
  // old account names still used by vendors or planned payments: move each to an account in the chart, all at once
  const inChart = c => (setup.categories || []).some(x => x.toLowerCase() === String(c).toLowerCase());
  const missing = new Map();
  for (const x of items) if ((x.area === 'Vendor' || x.area === 'Planned payment') && x.row.category && !inChart(x.row.category)) {
    const m = missing.get(x.row.category) || { vendors: [], payments: [] };
    (x.area === 'Vendor' ? m.vendors : m.payments).push(x.row); missing.set(x.row.category, m);
  }
  const moves = [...missing].map(([old, m]) => { const [el, i] = accountField(`${old} (${m.vendors.length} vendor(s), ${m.payments.length} planned)`); return { m, el, i }; });
  const replace = moves.length ? [h('h3', {}, 'Replace old account names'), form([h('p', {}, 'Choose the account to use instead. Leave a row blank to skip it.'), h('div', { className: 'grid' }, moves.map(x => x.el))], async () => {
    const chosen = moves.filter(x => x.i.value);
    if (!chosen.length) throw new Error('Choose at least one account.');
    const names = new Set(chosen.flatMap(x => x.m.vendors.map(v => v.name)));
    const old = (bills || []).filter(b => names.has(b.supplier)).length;
    if (old && !confirm(`${old} saved bill(s) of these vendors may move to the new account in the reports. Continue?`)) throw new Error('Nothing was changed.');
    for (const x of chosen) {
      for (const v of x.m.vendors) await write('cd_suppliers', { category: x.i.value }, v.id);
      for (const p of x.m.payments) await write('cd_plan', { category: x.i.value }, p.id);
    }
  })] : [];
  return [h('div', { className: 'card' }, h('b', {}, 'Monthly figures: safety copy'), h('p', {}, copy ? `Saved as at ${nice(copy.today)}. New or changed entries since then will show as differences.` : 'Save a copy now, before anything is changed.'),
    h('div', { className: 'bar' }, h('button', { type: 'button', className: 'main', onclick: keep }, 'Save copy'), copy ? h('button', { type: 'button', onclick: check }, 'Compare') : ''), result),
    ...replace, h('h3', {}, `${items.length} item(s) to tidy`), items.length ? table([['Area', x => x.area], ['Name', x => x.name], ['Problem', x => x.problem], ['', x => x.area === 'Branch' ? '' : fix(x)]], items) : h('p', {}, 'Everything is linked.')];
}

// ERP control-plane reads stay small and lazy. Existing Cash Desk tables remain
// untouched, so this screen can be shipped before the ledger migration.
const coreDb = () => sb.schema('core');
async function loadCore() {
  try {
    const read = (table, order) => coreDb().from(table).select('*').order(order, { ascending: true }).then(ok);
    const optionalClientErrors = async () => {
      try { return await coreDb().from('client_error_events').select('id,occurred_at,user_id,route,message,stack,context,resolved_at,resolved_by').order('occurred_at', { ascending: false }).limit(200).then(ok); }
      catch (e) { if (/client_error_events|relation .* does not exist|schema cache/i.test(e.message || '')) return []; throw e; }
    };
    const migration = async () => {
      try {
        const db = sb.schema('fin');
        const [summary, exceptions, runs] = await Promise.all([
          db.from('legacy_migration_summary').select('*').order('source_table').then(ok),
          db.from('legacy_migration_exceptions').select('source_table,source_id,source_amount,error,updated_at').limit(100).then(ok),
          db.from('legacy_migration_runs').select('*').order('started_at', { ascending: false }).limit(1).then(ok)
        ]);
        return { loaded: true, error: '', summary, exceptions, lastRun: runs[0] || null };
      } catch (e) {
        if (/legacy_migration|relation .* does not exist|schema cache/i.test(e.message || '')) return { loaded: false, error: '', summary: [], exceptions: [], lastRun: null };
        throw e;
      }
    };
    const [company, branches, departments, roles, permissions, rolePermissions, userRoles, userBranches, approvalRules, approvalRequests, attachments, clientErrors, migrationData] = await Promise.all([
      read('company', 'id'), read('branches', 'name'), read('departments', 'name'), read('roles', 'code'),
      read('permissions', 'code'), read('role_permissions', 'role_code'), read('user_roles', 'created_at'), read('user_branches', 'branch_id'),
      sb.schema('core').from('approval_rules').select('*').order('document_type').order('min_amount').then(ok),
      sb.schema('core').from('approval_requests').select('*').order('submitted_at', { ascending: false }).limit(250).then(ok),
      sb.schema('core').from('attachments').select('*').order('created_at', { ascending: false }).limit(500).then(ok),
      optionalClientErrors(), migration()
    ]);
    erpCore = { loaded: true, error: '', company: company[0] || null, branches, departments, roles, permissions, rolePermissions, userRoles, userBranches, approvalRules, approvalRequests, attachments, clientErrors };
    erpMigration = migrationData;
  } catch (e) {
    erpCore = { ...erpCore, loaded: false, error: e.message || String(e) };
  }
  return erpCore;
}
async function loadLedger() {
  try {
    const db = sb.schema('acct');
    const optionalTaxCodes = async () => {
      try { return await db.from('tax_codes').select('*').order('code').then(ok); }
      catch (e) { if (/tax_codes|relation .* does not exist|schema cache/i.test(e.message || '')) return []; throw e; }
    };
    const optionalFixedAssets = async () => {
      try { return await db.from('fixed_asset_schedule').select('*').order('asset_no').then(ok); }
      catch (e) { if (/fixed_asset_schedule|relation .* does not exist|schema cache/i.test(e.message || '')) return []; throw e; }
    };
    const [accounts, periods, postingRules, taxCodes, fixedAssets] = await Promise.all([
      db.from('accounts').select('*').order('code').then(ok),
      db.from('fiscal_periods').select('*').order('period_start', { ascending: false }).then(ok),
      db.from('posting_rules').select('*').order('document_type').order('rule_name').then(ok),
      optionalTaxCodes(), optionalFixedAssets()
    ]);
    erpLedger = { loaded: true, error: '', accounts, periods, postingRules, taxCodes, fixedAssets };
  } catch (e) { erpLedger = { ...erpLedger, loaded: false, error: e.message || String(e) }; }
  return erpLedger;
}
async function loadJournal() {
  try {
    const db = sb.schema('acct');
    const paged = async (table, select, order = 'id') => {
      const out = [];
      for (let from = 0; ; from += 1000) {
        const rows = await db.from(table).select(select).order(order, { ascending: false }).range(from, from + 999).then(ok);
        out.push(...rows); if (rows.length < 1000) return out;
      }
    };
    const [entries, lines, trial] = await Promise.all([
      paged('journal_entries', '*', 'entry_date'),
      paged('journal_lines', '*', 'id'),
      db.from('trial_balance').select('*').order('code').then(ok)
    ]);
    erpJournal = { loaded: true, error: '', entries, lines, trial };
  } catch (e) { erpJournal = { ...erpJournal, loaded: false, error: e.message || String(e) }; }
  return erpJournal;
}
async function loadFinAlloc() {
  try { finAlloc = { loaded: true, error: '', rows: await sb.schema('fin').from('settlement_allocations').select('*').order('created_at', { ascending: false }).then(ok) }; }
  catch (e) { finAlloc = { loaded: false, error: e.message || String(e), rows: [] }; }
  return finAlloc;
}
async function loadProcurement() {
  try {
    const db = sb.schema('procurement');
    const [requests, lines, prices, orders, orderLines, receipts, receiptLines, matches, bills, billLines, billMatches, payments, paymentStatus] = await Promise.all([
      db.from('purchase_requests').select('*').order('created_at', { ascending: false }).limit(250).then(ok),
      db.from('purchase_request_lines').select('*').limit(2000).then(ok),
      db.from('vendor_price_history').select('*').order('valid_from', { ascending: false }).limit(500).then(ok),
      db.from('purchase_orders').select('*').order('created_at', { ascending: false }).limit(250).then(ok),
      db.from('purchase_order_lines').select('*').limit(2000).then(ok),
      db.from('goods_receipts').select('*').order('received_on', { ascending: false }).limit(250).then(ok),
      db.from('goods_receipt_lines').select('*').limit(2000).then(ok),
      db.from('order_match_status').select('*').order('po_no').then(ok),
      db.from('vendor_bills').select('*').order('created_at', { ascending: false }).limit(250).then(ok),
      db.from('vendor_bill_lines').select('*').limit(2000).then(ok),
      db.from('bill_match_status').select('*').order('invoice_date', { ascending: false }).then(ok),
      sb.schema('fin').from('bill_payment_allocations').select('*').order('created_at', { ascending: false }).limit(500).then(ok),
      sb.schema('fin').from('bill_payment_status').select('*').order('invoice_no').then(ok)
    ]);
    erpProcurement = { loaded: true, error: '', requests, lines, prices, orders, orderLines, receipts, receiptLines, matches, bills, billLines, billMatches, payments, paymentStatus };
  } catch (e) { erpProcurement = { ...erpProcurement, loaded: false, error: e.message || String(e) }; }
  return erpProcurement;
}
// ERP datasets are intentionally loaded on demand. The Cash Desk can render
// immediately; opening an ERP tab starts only the data needed by that tab.
const moduleLoads = new Map(), moduleLoading = new Set();
const tabModules = {
  Company: ['core'], Administration: ['core'], Changes: ['core'], 'Sign documents': ['core'],
  Accounts: ['core', 'ledger'], Journal: ['core', 'ledger', 'journal'],
  Sales: ['core', 'ledger', 'journal'],
  Procurement: ['core', 'ledger', 'procurement'],
  // Card and aggregator reports are sales adjustments. They need the same
  // account map, trial balance and journal register as the Sales screen before
  // the posting-impact preview can be rendered.
  Aggregators: ['core', 'ledger', 'journal', 'finAlloc'],
  Settlements: ['core', 'ledger', 'journal', 'finAlloc'],
  Reports: ['core', 'ledger', 'journal', 'finAlloc', 'procurement'], Monthly: ['procurement']
};
const moduleJobs = { core: loadCore, ledger: loadLedger, journal: loadJournal, finAlloc: loadFinAlloc, procurement: loadProcurement };
const tabRefreshQueued = new Set();
async function ensureTabData(name) {
  const modules = tabModules[name] || [];
  if (!modules.length) return;
  const jobs = modules.map(module => {
    if (!moduleLoads.has(module)) {
      moduleLoading.add(module);
      const job = Promise.resolve().then(() => moduleJobs[module]()).finally(() => moduleLoading.delete(module));
      moduleLoads.set(module, job);
    }
    return moduleLoads.get(module);
  });
  await Promise.all(jobs);
}
function scheduleTabData(name) {
  const modules = tabModules[name] || [];
  if (!modules.length || tabRefreshQueued.has(name)) return;
  if (modules.every(module => moduleLoads.has(module) && !moduleLoading.has(module))) return;
  tabRefreshQueued.add(name);
  ensureTabData(name).then(() => { tabRefreshQueued.delete(name); if (tab === name) draw(); })
    .catch(e => { tabRefreshQueued.delete(name); reportClientError(e, { source: 'lazy-module-load', screen: name }); if (tab === name) draw(); });
}
const moduleBusy = name => moduleLoading.has(name) ? h('div', { className: 'card erp-notice' }, h('b', {}, `Loading ${name}…`), h('p', {}, 'The rest of Finance Desk is already available. This module is loading its own data.')) : '';
const coreForm = (body, save) => {
  const msg = h('span', { className: 'msg', role: 'status' }), btn = h('button', { className: 'main' }, 'Save');
  const f = h('form', { className: 'card' }, body, h('div', { className: 'bar' }, btn, msg));
  f.onsubmit = async e => {
    e.preventDefault(); btn.disabled = true; msg.textContent = 'Saving…';
    try { await save(); await loadCore(); draw(); }
    catch (err) { msg.textContent = err.message || String(err); btn.disabled = false; }
  };
  return f;
};
const coreSelect = (label, options) => {
  const i = h('select', {}, options.map(([value, text]) => new Option(text, value)));
  return [h('label', {}, label, i), i];
};
const coreNotice = () => h('div', { className: 'card erp-notice' },
  h('b', {}, moduleLoading.has('core') ? 'Loading ERP foundation…' : 'ERP foundation is not connected yet'),
  h('p', {}, moduleLoading.has('core') ? 'The workspace is ready; this module is loading its company, branch and access data.' : erpCore.error || 'Run app23.sql and app24.sql in the Finance Desk Supabase project, then expose the core and procurement schemas in the Data API.'),
  h('p', { className: 'msg' }, 'Your existing Cash Desk records and sign-in remain available while this foundation is staged.'));
const roleName = code => erpCore.roles.find(r => r.code === code)?.name || code;
const branchName = id => erpCore.branches.find(b => b.id === id)?.name || 'All branches';
const documentName = type => ({ bill: 'Bill', payment: 'Payment', purchase_request: 'Purchase request', purchase_order: 'Purchase order', journal: 'Journal', payroll: 'Payroll', petty_topup: 'Petty cash top-up', petty_claim: 'Petty cash claim', vendor_bill: 'Vendor bill', vendor_payment: 'Vendor payment', bank_receipt: 'Bank receipt', bank_payment: 'Bank payment', sale: 'Daily sales', aggregator_payout: 'Aggregator payout', petty_expense: 'Petty cash expense', manual: 'Manual journal' }[type] || type);
function settlementAllocationPanel() {
  const heading = h('div', { className: 'section-heading' }, h('div', {}, h('span', { className: 'eyebrow' }, 'Settlement bridge'), h('h3', {}, 'Match receipts to sales statements'), h('p', {}, 'Allocate each aggregator/card bank receipt to the statement days it covers. The preview shows the remaining unallocated amount before saving.')));
  if (!finAlloc.loaded) return [heading, moduleLoading.has('finAlloc') ? moduleBusy('settlement allocations') : h('div', { className: 'card erp-notice' }, h('b', {}, 'Settlement allocation is not connected'), h('p', {}, finAlloc.error || 'Run cashdesk-db/app26.sql after app25.sql to enable receipt-to-statement allocation.'))];
  const receipts = bank.filter(x => +x.money_in > 0 && /^(aggregator|card) settlement$/i.test(x.type));
  const statementsById = new Map(statements.map(x => [String(x.id), x]));
  const salesFor = s => sales.find(x => x.day === s?.day && x.branch === s?.branch);
  const salesSummary = s => {
    const row = salesFor(s);
    return row ? `POS ${money(gross(row))} · ${row.branch} · ${nice(row.day)}` : 'No saved POS day';
  };
  const allocatedFor = id => sum(finAlloc.rows.filter(x => x.bank_id === id).map(x => x.allocated_amount));
  const [bl, receipt] = coreSelect('Bank receipt', [['', 'Choose a receipt'], ...receipts.map(x => [String(x.id), `${nice(x.day)} · ${x.category || x.payee || x.type} · AED ${money(x.money_in)}${x.ref ? ` · ${x.ref}` : ''}`])]);
  const [sl, statement] = coreSelect('Sales statement day', [['', 'Choose a statement'], ...statements.map(x => [String(x.id), `${nice(x.day)} · ${x.branch} · ${x.channel} · Net AED ${money(+x.gross - +x.commission - +x.other)}`])]);
  const [al, amount] = field('Allocated amount', 'number'), [nl, notes] = field('Notes');
  const preview = h('p', { className: 'erp-impact' });
  const refresh = () => { const b = receipts.find(x => String(x.id) === receipt.value), s = statementsById.get(statement.value), pos = salesFor(s); amount.value = b && s ? Math.max(0, Math.min(+b.money_in - allocatedFor(b.id), +s.gross - +s.commission - +s.other)) : ''; preview.textContent = b ? `Receipt remaining: AED ${money(+b.money_in - allocatedFor(b.id))}${s ? ` · statement net: AED ${money(+s.gross - +s.commission - +s.other)} · ${salesSummary(s)}${pos ? ` · POS vs statement: AED ${money(gross(pos) - (+s.gross || 0))}` : ''}` : ''}` : 'Choose a receipt and statement to preview the allocation.'; };
  receipt.onchange = statement.onchange = refresh; refresh();
  const save = coreForm([h('h3', {}, 'Allocate receipt'), h('div', { className: 'grid' }, bl, sl, al, nl), preview], async () => {
    const b = receipts.find(x => String(x.id) === receipt.value), s = statementsById.get(statement.value), v = +amount.value;
    if (!b || !s || !(v > 0)) throw new Error('Choose a receipt, statement and positive amount.');
    if (v > +b.money_in - allocatedFor(b.id) + 0.005) throw new Error('The allocation is greater than the receipt balance.');
    ok(await sb.schema('fin').from('settlement_allocations').insert({ bank_id: b.id, statement_id: s.id, allocated_amount: v, notes: notes.value.trim(), created_by: me || null }));
    await loadFinAlloc();
  });
  const rows = finAlloc.rows.map(x => { const b = bank.find(v => v.id === x.bank_id), s = statementsById.get(String(x.statement_id)), pos = salesFor(s); return { ...x, receipt: b ? `${nice(b.day)} · ${b.ref || b.category || b.type} · AED ${money(b.money_in)}` : x.bank_id, statement: s ? `${nice(s.day)} · ${s.branch} · ${s.channel} · AED ${money(s.gross - s.commission - s.other)}` : x.statement_id, pos: pos ? `${nice(pos.day)} · ${pos.branch} · AED ${money(gross(pos))}` : 'No saved POS day', variance: pos && s ? gross(pos) - (+s.gross || 0) : null }; });
  return [heading, save, rows.length ? table([['Bank receipt', r => r.receipt], ['Aggregator statement', r => r.statement], ['Branch sales', r => r.pos], ['POS vs gross', r => r.variance == null ? '—' : money(r.variance), 1], ['Allocated', r => money(r.allocated_amount), 1], ['Notes', r => r.notes], ['', r => h('button', { type: 'button', onclick: async () => { if (!confirm('Remove this allocation?')) return; ok(await sb.schema('fin').from('settlement_allocations').delete().eq('id', r.id)); await loadFinAlloc(); draw(); } }, 'Remove')]], rows) : h('p', { className: 'msg' }, 'No receipt allocations yet.')];
}

function periodControlPanel() {
  const heading = h('div', { className: 'section-heading' },
    h('div', {}, h('span', { className: 'eyebrow' }, 'Period control'), h('h3', {}, 'Protect the books by period'),
      h('p', {}, 'Open periods accept controlled postings. Lock a period while reviewing it; close only after all drafts are resolved. Every state change is audited.')));
  const db = sb.schema('acct');
  const action = (period, status, label, confirmText) => h('button', { type: 'button', onclick: async () => {
    if (confirmText && !confirm(confirmText)) return;
    try { ok(await db.rpc('set_period_status', { p_period_id: period.id, p_status: status })); await loadLedger(); draw(); }
    catch (e) { alert(e.message || String(e)); }
  } }, label);
  const rows = erpLedger.periods.map(p => {
    const actions = p.status === 'open'
      ? [action(p, 'locked', 'Lock'), action(p, 'closed', 'Close', 'Close this fiscal period? Draft journals will block closing.')]
      : p.status === 'locked'
        ? [action(p, 'open', 'Reopen'), action(p, 'closed', 'Close', 'Close this fiscal period? Draft journals will block closing.')]
        : [action(p, 'open', 'Reopen')];
    return { ...p, range: `${nice(p.period_start)} – ${nice(p.period_end)}`, state: h('span', { className: 'status-badge ' + (p.status === 'open' ? 'good' : p.status === 'locked' ? 'warn' : 'muted') }, p.status), actions: h('div', { className: 'row-actions' }, actions) };
  });
  return [heading, rows.length ? table([['Fiscal period', r => r.range], ['Status', r => r.state], ['Changed', r => r.locked_at ? nice(r.locked_at.slice(0, 10)) : '—'], ['', r => r.actions]], rows) : h('p', { className: 'msg' }, 'No fiscal periods are configured yet.')];
}

function openingBalanceForm() {
  if (!erpLedger.loaded) return [];
  const openPeriods = erpLedger.periods.filter(p => p.status === 'open').sort((a, b) => a.period_start.localeCompare(b.period_start));
  if (!openPeriods.length) return [h('div', { className: 'card erp-notice' }, h('b', {}, 'Opening balance posting is paused'), h('p', {}, 'Open a fiscal period before entering migration balances.'))];
  const accounts = erpLedger.accounts.filter(a => a.active).sort((a, b) => a.code.localeCompare(b.code));
  const accountOptions = [['', 'Choose account'], ...accounts.map(a => [a.id, `${a.code} · ${a.name} (${a.account_type})`])];
  const branchOptions = [['', 'Company-wide'], ...erpCore.branches.filter(b => b.active).map(b => [b.id, b.name])];
  const periodOptions = openPeriods.map(p => [p.id, `${nice(p.period_start)} – ${nice(p.period_end)}`]);
  const [pl, period] = coreSelect('Opening period', periodOptions), [dl, date] = field('Posting date', 'date');
  const [bl, branch] = coreSelect('Branch attribution', branchOptions), [dal, debit] = coreSelect('Debit account', accountOptions), [cal, credit] = coreSelect('Credit account', accountOptions);
  const [al, amount] = field('Amount (AED)', 'number'), [ml, memo] = field('Source / memo');
  const [sl, state] = coreSelect('Save as', [['draft', 'Draft for review'], ['posted', 'Post now']]);
  const first = () => openPeriods.find(p => String(p.id) === period.value) || openPeriods[0];
  period.value = String(openPeriods[0].id); date.value = openPeriods[0].period_start; date.readOnly = true; amount.min = '0.01'; amount.step = '0.01';
  period.onchange = () => { const p = first(); date.value = p.period_start; refreshImpact(); };
  const impact = h('div', { className: 'erp-impact', role: 'status' });
  const refreshImpact = () => {
    const d = accounts.find(a => String(a.id) === debit.value), c = accounts.find(a => String(a.id) === credit.value), v = +amount.value || 0, p = first();
    if (!d || !c || v <= 0) {
      impact.replaceChildren(h('p', { className: 'erp-impact' }, 'Choose two accounts and an amount to preview the opening impact before saving.'));
      return;
    }
    const branchLabel = branch.value ? branch.options[branch.selectedIndex].text : 'Company-wide';
    impact.replaceChildren(postingImpactPreview('Opening balance', [
      { account: d, source: 'Opening debit', debit: v, credit: 0, memo: memo.value, branch: branchLabel },
      { account: c, source: 'Opening credit', debit: 0, credit: v, memo: memo.value, branch: branchLabel }
    ], `First-day posting for ${nice(p.period_start)} · ${state.value === 'posted' ? 'will post now' : 'saved as a draft for review'}.`));
  };
  [debit, credit, amount, branch].forEach(i => { i.addEventListener('input', refreshImpact); i.addEventListener('change', refreshImpact); }); refreshImpact();
  const msg = h('span', { className: 'msg', role: 'status' });
  const form = h('form', { className: 'card' }, h('h3', {}, 'Opening balance'), h('p', { className: 'msg' }, 'Opening balances are dated to the first day of an open period and create a traceable double-entry journal. Use a draft first when the migration needs review.'),
    h('div', { className: 'grid' }, pl, dl, bl, dal, cal, al, ml, sl), impact, h('div', { className: 'bar' }, h('button', { className: 'main' }, 'Save opening balance'), msg));
  form.onsubmit = async e => {
    e.preventDefault(); msg.textContent = 'Saving…'; form.querySelector('button').disabled = true;
    try {
      const result = ok(await sb.schema('acct').rpc('create_opening_balance', { p_entry_date: date.value, p_debit_account: debit.value, p_credit_account: credit.value, p_amount: +amount.value, p_branch_id: branch.value || null, p_memo: memo.value.trim(), p_post: state.value === 'posted' }));
      msg.textContent = `${result.status === 'posted' ? 'Posted' : 'Saved as draft'} ${result.entry_no}.`; await loadJournal(); draw();
    } catch (e2) { msg.textContent = e2.message || String(e2); form.querySelector('button').disabled = false; }
  };
  return [h('div', { className: 'section-heading' }, h('div', {}, h('span', { className: 'eyebrow' }, 'Migration control'), h('h3', {}, 'Set opening balances'), h('p', {}, 'The preview names the exact accounts and branch that will change.'))), form];
}

function openErpAttachments(entitySchema, entityTable, entityId, label, options = {}) {
  erpAttachmentTarget = { entitySchema, entityTable, entityId: String(entityId), label, ...options };
  draw();
}
function erpAttachmentWorkspace() {
  const target = erpAttachmentTarget;
  if (!target) return null;
  const rows = (erpCore.attachments || []).filter(x => x.entity_schema === target.entitySchema && x.entity_table === target.entityTable && String(x.entity_id) === String(target.entityId));
  const input = h('input', { type: 'file', multiple: true, accept: 'application/pdf,image/*,.csv,.xlsx,.xls,.doc,.docx' });
  const msg = h('span', { className: 'msg', role: 'status' });
  const driveDate = target.day || today(), driveSupplier = String(target.supplier || 'Unassigned supplier').trim() || 'Unassigned supplier';
  const driveYear = driveDate.slice(0, 4), driveMonth = driveDate.slice(5, 7) || '01';
  const drivePathPart = value => String(value || '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-').replace(/\s+/g, ' ').trim().slice(0, 100) || 'Unassigned supplier';
  const driveFolder = `${drivePathPart(driveSupplier)} / ${driveYear} / ${driveMonth}`;
  const form = h('form', { className: 'card' }, h('h3', {}, 'Add supporting documents'),
    h('p', { className: 'msg' }, target.drive ? `Files are saved to Google Drive · WOFL Documents / ${driveFolder}` : 'Attach the invoice, delivery note, contract or other evidence to this record. Files stay private in Supabase Storage.'),
    h('label', {}, 'Files', input), h('div', { className: 'bar' }, h('button', { className: 'main' }, 'Upload documents'), msg));
  form.onsubmit = async e => {
    e.preventDefault(); const files = [...(input.files || [])]; if (!files.length) { msg.textContent = 'Choose at least one file.'; return; }
    const button = form.querySelector('button.main'); button.disabled = true; msg.textContent = 'Uploading…';
    try {
      for (const file of files) {
        if (file.size > 15 * 1024 * 1024) throw new Error(`${file.name} is larger than the 15 MB limit.`);
        const safeName = file.name.replace(/[^a-zA-Z0-9._-]+/g, '_').slice(-150) || 'document';
        const token = `${Date.now()}-${crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2)}`;
        let path, stored;
        if (target.drive) {
          const driveName = `${token}-${safeName}`;
          const driveSave = `${encodeURIComponent(drivePathPart(driveSupplier))}/${driveYear}/${driveMonth}/${encodeURIComponent(driveName)}`;
          const response = await sb.functions.invoke(`gdrive?root=${encodeURIComponent('WOFL Documents')}&save=${driveSave}`, { body: file });
          if (response.error) throw new Error(response.error.message || 'Google Drive upload failed.');
          stored = response.data;
          if (!stored?.id) throw new Error('Google Drive did not return a file id.');
          path = `gdrive:${stored.id}`;
        } else {
          path = `${target.entityTable}/${target.entityId}/${token}-${safeName}`;
          ok(await sb.storage.from('erp-documents').upload(path, file, { contentType: file.type || 'application/octet-stream', upsert: false }));
        }
        try { ok(await sb.schema('core').from('attachments').insert({ entity_schema: target.entitySchema, entity_table: target.entityTable, entity_id: String(target.entityId), file_path: path, file_name: file.name, mime_type: file.type || 'application/octet-stream', size_bytes: file.size, uploaded_by: me })); }
        catch (err) {
          if (!target.drive) await sb.storage.from('erp-documents').remove([path]);
          throw err;
        }
      }
      input.value = ''; await loadCore(); draw();
    } catch (err) { msg.textContent = err.message || String(err); button.disabled = false; }
  };
  const openFile = async row => {
    try {
      if (String(row.file_path || '').startsWith('gdrive:')) {
        const response = await sb.functions.invoke(`gdrive?get=${encodeURIComponent(String(row.file_path).slice(7))}`, { method: 'GET' });
        if (response.error) throw new Error(response.error.message || 'Could not open the Google Drive document.');
        const blob = response.data instanceof Blob ? response.data : new Blob([response.data], { type: row.mime_type || 'application/octet-stream' });
        const url = URL.createObjectURL(blob); window.open(url, '_blank', 'noopener'); setTimeout(() => URL.revokeObjectURL(url), 60000); return;
      }
      const url = ok(await sb.storage.from('erp-documents').createSignedUrl(row.file_path, 3600)); window.open(url.signedUrl, '_blank', 'noopener');
    } catch (err) { alert(err.message || String(err)); }
  };
  const fileRows = rows.map(row => ({ ...row, size: `${Math.max(1, Math.round((+row.size_bytes || 0) / 1024))} KB`, added: row.created_at ? new Date(row.created_at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }) : '—', action: h('button', { type: 'button', onclick: () => openFile(row) }, 'Open') }));
  return h('section', { className: 'card admin-panel' }, h('div', { className: 'section-heading' }, h('div', {}, h('span', { className: 'eyebrow' }, target.drive ? 'Google Drive evidence' : 'Document evidence'), h('h3', {}, target.label), h('p', {}, target.drive ? `Folder: WOFL Documents / ${driveFolder}. The transaction remains linked in Finance Desk for audit.` : 'The record remains linked to every uploaded file for later review and audit.')), h('button', { type: 'button', onclick: () => { erpAttachmentTarget = null; draw(); } }, 'Close')), form, fileRows.length ? table([['File', r => r.file_name], ['Type', r => r.mime_type], ['Size', r => r.size], ['Added', r => r.added], ['', r => r.action]], fileRows) : h('p', { className: 'msg' }, 'No supporting documents are attached yet.'));
}

function journalScreen() {
  const intro = h('section', { className: 'erp-hero' },
    h('div', {}, h('span', { className: 'eyebrow' }, 'Accounting control'), h('h2', {}, 'Journal and trial balance'),
      h('p', {}, 'Create a balanced entry, preview exactly which accounts and branch will change, then post it into the open period. Posted journals cannot be edited or deleted.' )),
    h('div', { className: 'erp-hero-stat' }, h('b', {}, `${erpJournal.entries.filter(e => e.status === 'posted').length}`), h('span', {}, 'posted journals')));
  if (!erpJournal.loaded) return [intro, moduleLoading.has('journal') ? moduleBusy('journal register') : h('div', { className: 'card erp-notice' }, h('b', {}, 'Journal workflow is not connected'), h('p', {}, erpJournal.error || 'Run cashdesk-db/app27.sql to enable controlled journal posting.'))];
  const db = sb.schema('acct'), accounts = erpLedger.accounts.filter(a => a.active).sort((a, b) => a.code.localeCompare(b.code));
  const accountOptions = [['', 'Choose account'], ...accounts.map(a => [a.id, `${a.code} · ${a.name} (${a.account_type})`])];
  const branchOptions = [['', 'Company-wide'], ...erpCore.branches.filter(b => b.active).map(b => [b.id, b.name])];
  const [dl, date] = field('Entry date', 'date'), [xl, description] = field('Description'), [bl, branch] = coreSelect('Branch attribution', branchOptions);
  const [dal, debit] = coreSelect('Debit account', accountOptions), [cal, credit] = coreSelect('Credit account', accountOptions);
  const [al, amount] = field('Amount (AED)', 'number'), [ml, memo] = field('Memo / source reference');
  date.value = today(); amount.min = '0.01'; amount.step = '0.01';
  const [sl, state] = coreSelect('Save as', [['draft', 'Draft for review'], ['posted', 'Post now']]);
  const ledgerPreview = h('div');
  const refreshImpact = () => {
    const d = accounts.find(a => String(a.id) === debit.value), c = accounts.find(a => String(a.id) === credit.value), v = +amount.value || 0;
    const branchLabel = branch.value ? branch.options[branch.selectedIndex].text : 'Company-wide';
    ledgerPreview.replaceChildren(d && c && v > 0
      ? postingImpactPreview('Manual journal', [{ account: d, source: 'Manual debit', debit: v, credit: 0, memo: memo.value, branch: branchLabel }, { account: c, source: 'Manual credit', debit: 0, credit: v, memo: memo.value, branch: branchLabel }], 'This is a balanced preview only; the entry is posted after you submit the form.')
      : h('p', { className: 'erp-impact' }, 'Choose two accounts and an amount to see before / after balances.'));
  };
  [debit, credit, amount, branch, memo].forEach(i => { i.addEventListener('input', refreshImpact); i.addEventListener('change', refreshImpact); }); refreshImpact();
  const msg = h('span', { className: 'msg', role: 'status' });
  const form = h('form', { className: 'card' }, h('h3', {}, 'New journal entry'), h('p', { className: 'msg' }, 'This controlled form creates two balanced lines. Use the source reference so another reviewer can trace the posting.'),
    h('div', { className: 'grid' }, dl, xl, bl, dal, cal, al, ml, sl), ledgerPreview, h('div', { className: 'bar' }, h('button', { className: 'main' }, 'Save journal'), msg));
  form.onsubmit = async e => {
    e.preventDefault(); msg.textContent = 'Saving…'; form.querySelector('button').disabled = true;
    try {
      const result = ok(await db.rpc('create_simple_journal', { p_entry_date: date.value, p_description: description.value.trim(), p_debit_account: debit.value, p_credit_account: credit.value, p_amount: +amount.value, p_branch_id: branch.value || null, p_memo: memo.value.trim(), p_post: state.value === 'posted' }));
      msg.textContent = `${result.status === 'posted' ? 'Posted' : 'Saved as draft'} ${result.entry_no}.`; await loadJournal(); draw();
    } catch (err) { msg.textContent = err.message || String(err); form.querySelector('button').disabled = false; }
  };
  const account = id => { const a = accounts.find(x => x.id === id); return a ? `${a.code} · ${a.name}` : id || '—'; };
  const linesFor = id => erpJournal.lines.filter(l => l.journal_entry_id === id);
  const rows = erpJournal.entries.map(e => {
    const lines = linesFor(e.id), d = lines.find(l => +l.debit > 0), c = lines.find(l => +l.credit > 0), branchName = branchOptions.find(x => String(x[0]) === String(e.branch_id))?.[1] || 'Company-wide';
    const action = e.status === 'draft' ? h('div', { className: 'row-actions' }, h('button', { type: 'button', onclick: async () => { try { ok(await db.rpc('post_journal', { p_entry_id: e.id })); await loadJournal(); draw(); } catch (err) { alert(err.message || String(err)); } } }, 'Post'), h('button', { type: 'button', onclick: async () => { if (!confirm('Delete this draft journal?')) return; ok(await db.from('journal_entries').delete().eq('id', e.id)); await loadJournal(); draw(); } }, 'Delete'))
      : e.status === 'posted' ? h('button', { type: 'button', onclick: async () => { const reason = prompt('Reason for voiding this posted journal:'); if (!reason?.trim()) return; try { ok(await db.rpc('void_journal', { p_entry_id: e.id, p_reason: reason.trim() })); await loadJournal(); draw(); } catch (err) { alert(err.message || String(err)); } } }, 'Void') : '';
    return { ...e, branchName, debit: d ? `${account(d.account_id)} · AED ${money(d.debit)}` : '—', credit: c ? `${account(c.account_id)} · AED ${money(c.credit)}` : '—', statusBadge: h('span', { className: 'status-badge ' + (e.status === 'posted' ? 'good' : e.status === 'void' ? 'muted' : 'warn') }, e.status), action };
  });
  const trialRows = erpJournal.trial.filter(r => Math.abs(+r.balance) > 0.005).map(r => ({ ...r, account: `${r.code} · ${r.name}`, state: +r.balance >= 0 ? money(r.balance) : `(${money(Math.abs(r.balance))})` }));
  const pAndL = new Map();
  for (const e of erpJournal.entries.filter(x => x.status === 'posted')) for (const l of linesFor(e.id)) {
    const a = accounts.find(x => x.id === l.account_id); if (!a || !['revenue', 'expense'].includes(a.account_type)) continue;
    const key = e.branch_id || 'company'; const row = pAndL.get(key) || { branch: branchOptions.find(x => String(x[0]) === String(key))?.[1] || 'Company-wide', revenue: 0, expense: 0 };
    row[a.account_type] += a.account_type === 'revenue' ? (+l.credit - +l.debit) : (+l.debit - +l.credit); pAndL.set(key, row);
  }
  return [intro, ...openingBalanceForm(), form, h('div', { className: 'section-heading' }, h('div', {}, h('span', { className: 'eyebrow' }, 'Branch transparency'), h('h3', {}, 'Posted P&L impact by branch'), h('p', {}, 'Only posted revenue and expense accounts are included. Historical transactions are already represented in the ERP ledger.'))),
    pAndL.size ? table([['Branch', r => r.branch], ['Revenue', r => money(r.revenue), 1], ['Expenses', r => money(r.expense), 1], ['Net', r => money(r.revenue - r.expense), 1]], [...pAndL.values()]) : h('p', { className: 'msg' }, 'No posted revenue or expense journals yet.'),
    h('div', { className: 'section-heading' }, h('div', {}, h('span', { className: 'eyebrow' }, 'Journal register'), h('h3', {}, 'Recent entries'), h('p', {}, 'Drafts can be reviewed and posted. Posted entries can only be voided, never edited.'))),
    rows.length ? table([['No.', r => r.entry_no], ['Date', r => nice(r.entry_date)], ['Description', r => r.description], ['Branch', r => r.branchName], ['Debit', r => r.debit], ['Credit', r => r.credit], ['Status', r => r.statusBadge], ['', r => r.action]], rows) : h('p', { className: 'msg' }, 'No journals have been created.'),
    h('div', { className: 'section-heading' }, h('div', {}, h('span', { className: 'eyebrow' }, 'Control report'), h('h3', {}, 'Trial balance'), h('p', {}, 'Posted debits and credits by chart-of-account record. Zero-balance accounts are hidden for readability.'))),
    trialRows.length ? table([['Account', r => r.account], ['Type', r => r.account_type], ['Debits', r => money(r.debits), 1], ['Credits', r => money(r.credits), 1], ['Balance', r => r.state, 1]], trialRows) : h('p', { className: 'msg' }, 'No posted journal balances yet.')];
}

function branchEditor(row) {
  const [cl, code] = field('Branch code'), [nl, name] = field('Branch name'), [al, address] = field('Address'), [ol, opened] = field('Opened on', 'date');
  setValues([[code, row?.code], [name, row?.name], [address, row?.address?.label || row?.address?.street || ''], [opened, row?.opened_on || '']]);
  return coreForm([h('h3', {}, row ? 'Edit branch' : 'Add branch'), h('div', { className: 'grid' }, cl, nl, al, ol)], async () => {
    const n = name.value.trim(), c = code.value.trim().toUpperCase();
    if (!n || !c) throw new Error('Enter a branch code and name.');
    const payload = { company_id: 1, code: c, name: n, address: address.value.trim() ? { label: address.value.trim() } : {}, opened_on: opened.value || null };
    if (row) ok(await coreDb().from('branches').update(payload).eq('id', row.id));
    else ok(await coreDb().from('branches').insert(payload));
  });
}

function departmentEditor(row) {
  const [cl, code] = field('Department code'), [nl, name] = field('Department name');
  setValues([[code, row?.code], [name, row?.name]]);
  return coreForm([h('h3', {}, row ? 'Edit department' : 'Add department'), h('div', { className: 'grid' }, cl, nl)], async () => {
    const n = name.value.trim(), c = code.value.trim().toUpperCase();
    if (!n || !c) throw new Error('Enter a department code and name.');
    if (row) ok(await coreDb().from('departments').update({ code: c, name: n }).eq('id', row.id));
    else ok(await coreDb().from('departments').insert({ company_id: 1, code: c, name: n }));
  });
}

function procurementScreen() {
  const purchaseOrders = erpProcurement.orders || [];
  const purchaseOrderLines = erpProcurement.orderLines || [];
  const goodsReceipts = erpProcurement.receipts || [];
  const goodsReceiptLines = erpProcurement.receiptLines || [];
  const matchRows = erpProcurement.matches || [];
  const vendorBills = erpProcurement.bills || [];
  const vendorBillLines = erpProcurement.billLines || [];
  const billMatchRows = erpProcurement.billMatches || [];
  const paymentAllocations = erpProcurement.payments || [];
  const paymentStatusRows = erpProcurement.paymentStatus || [];
  const intro = h('section', { className: 'erp-hero' },
    h('div', {}, h('span', { className: 'eyebrow' }, 'Procurement & payables'), h('h2', {}, 'Vendors, purchase orders and bills'),
      h('p', {}, 'Start with a direct purchase order and receive against it, or capture a bill directly. Posting and payment allocation stay traceable to the vendor and branch.')),
    h('div', { className: 'erp-hero-stat' }, h('b', {}, `${(suppliers || []).length}`), h('span', {}, 'vendors')));
  if (!erpProcurement.loaded) return [intro, moduleLoading.has('procurement') ? moduleBusy('procurement') : h('div', { className: 'card erp-notice' }, h('b', {}, 'Procurement workflow is not connected'), h('p', {}, erpProcurement.error || 'Run cashdesk-db/app29.sql in the Finance Desk Supabase project, then expose the procurement schema in the Data API.'))];

  const vendorOptions = [['', 'No vendor selected yet'], ...(suppliers || []).filter(x => x.active !== false).sort((a, b) => a.name.localeCompare(b.name)).map(x => [String(x.id), x.name])];
  const branchOptions = [['', 'Company-wide'], ...erpCore.branches.filter(x => x.active).map(x => [x.id, x.name])];
  const accountOptions = [['', 'Choose posting account later'], ...erpLedger.accounts.filter(x => x.active && ['expense', 'asset', 'control'].includes(x.account_type)).map(x => [x.id, `${x.code} · ${x.name}`])];
  const pdfImportPanel = procurementBillPdfPanel(vendorOptions, branchOptions, accountOptions);
  const activeItems = (pItems || []).filter(x => x.status === 'approved' && x.active !== false);
  const approvedUoms = (uoms || []).filter(x => x.status === 'approved');
  const masterItemOptions = [['', 'Choose an item from Item Master'], ...activeItems.map(x => [x.id, `${x.name} · ${uomName(x.uom_id) || 'no base UOM'}`])];
  const masterUnitOptions = [['', 'Choose a UOM'], ...approvedUoms.map(x => [x.name, uomLabel(x)])];
  const itemField = (label, unit, price, onSelect) => {
    const [il, item] = field(label), picker = h('select', {}, masterItemOptions.map(([value, text]) => new Option(text, value)));
    picker.className = 'master-picker'; item.className = 'line-text-input'; item.placeholder = 'Or type a custom service / item';
    il.prepend(picker); item.masterPicker = picker;
    picker.onchange = () => {
      const found = activeItems.find(x => String(x.id) === String(picker.value));
      if (!found) return;
      item.value = found.name;
      const base = uomName(found.uom_id); if (base && (!unit.value || unit.value === 'each')) unit.value = base;
      if (price && !price.value) price.value = cents((+found.price || 0) / (+found.pack_size || 1));
      if (onSelect) onSelect(found);
    };
    item.oninput = () => { if (picker.value) picker.value = ''; if (onSelect) onSelect(null); };
    return [il, item];
  };
  const unitField = () => {
    const [ul, unit] = field('Unit / packing'), picker = h('select', {}, masterUnitOptions.map(([value, text]) => new Option(text, value)));
    picker.className = 'master-picker'; unit.className = 'line-text-input'; unit.placeholder = 'Or type a custom unit'; unit.value = 'each'; ul.prepend(picker); unit.masterPicker = picker;
    picker.onchange = () => { if (picker.value) unit.value = picker.value; };
    return [ul, unit];
  };
  const lineExtras = (description, vat, account, open = false, summary = 'Description, VAT and account coding') =>
    h('details', { className: 'form-details procurement-line-details', open }, h('summary', {}, summary), h('div', { className: 'grid procurement-line-extra-grid' }, description, vat, account));
  const [vl, vendor] = coreSelect('Vendor', vendorOptions), [bl, branch] = coreSelect('Branch attribution', branchOptions), [rl, required] = field('Required by', 'date'), [nl, notes] = field('PO notes');
  required.value = today();
  const linesBox = h('div', {}), totalBox = h('p', { className: 'erp-impact' }), lineRows = [];
  const recalc = () => {
    const sub = sum(lineRows.map(x => (+x.qty.value || 0) * (+x.price.value || 0)));
    const vat = sum(lineRows.map(x => (+x.qty.value || 0) * (+x.price.value || 0) * (+x.vat.value || 0) / 100));
    totalBox.textContent = `Estimated subtotal AED ${money(sub)} · VAT AED ${money(vat)} · Total AED ${money(sub + vat)}`;
  };
  const addLine = seed => {
    const [ql, qty] = field('Quantity', 'number'), [ul, unit] = unitField(), [pl, price] = field('Estimated unit price', 'number'), [dl, description] = field('Description'), [tl, vat] = coreSelect('VAT %', [['5', '5%'], ['0', '0%']]), [al, account] = coreSelect('Account (optional)', accountOptions), [il, item] = itemField('Item / service', unit, price);
    setValues([[item, seed?.item], [description, seed?.description], [qty, seed?.qty || 1], [unit, seed?.unit || 'each'], [price, seed?.price], [vat, String(seed?.vat ?? 5)], [account, seed?.account || '']]);
    const etisalatAccount = erpLedger.accounts.find(a => a.active && a.code === 'LEG-91BFDA92E5');
    const mapEtisalat = () => { if (/etisalat/i.test(item.value || '') && !account.value && etisalatAccount) account.value = etisalatAccount.id; };
    item.addEventListener('input', mapEtisalat); item.addEventListener('change', mapEtisalat); mapEtisalat();
    const found = activeItems.find(x => same(x.name, item.value)); if (found && item.masterPicker) item.masterPicker.value = found.id;
    const foundUnit = approvedUoms.find(x => same(x.name, unit.value)); if (foundUnit && unit.masterPicker) unit.masterPicker.value = foundUnit.name;
    const line = { item, description, qty, unit, price, vat, account };
    lineRows.push(line);
    const remove = h('button', { type: 'button', className: 'chip danger-chip', onclick: () => { lineRows.splice(lineRows.indexOf(line), 1); card.remove(); recalc(); } }, 'Remove line');
    const card = h('div', { className: 'procurement-line-card' }, h('div', { className: 'procurement-line-head' }, h('strong', {}, 'Purchase line'), h('span', { className: 'msg' }, 'Choose a master item to prefill UOM and price, or enter a custom service.')), h('div', { className: 'grid procurement-line-grid' }, il, ql, ul, pl), lineExtras(dl, tl, al, !!seed?.description || !!seed?.account), h('div', { className: 'procurement-line-actions' }, remove));
    [qty, price, vat].forEach(x => { x.oninput = recalc; x.onchange = recalc; });
    linesBox.append(card); recalc();
  };
  let editingDirectOrder = procurementOrderEdit && purchaseOrders.find(o => String(o.id) === String(procurementOrderEdit.id));
  if (editingDirectOrder && (editingDirectOrder.request_id || editingDirectOrder.status !== 'approved')) { procurementOrderEdit = null; editingDirectOrder = null; }
  if (editingDirectOrder) {
      vendor.value = String(editingDirectOrder.vendor_id || ''); vendor.disabled = true;
      branch.value = editingDirectOrder.branch_id || ''; required.value = editingDirectOrder.required_by || '';
      notes.value = editingDirectOrder.notes || '';
      purchaseOrderLines.filter(x => String(x.purchase_order_id) === String(editingDirectOrder.id)).forEach(line => addLine({ item: line.item_label, description: line.description, qty: line.quantity, unit: line.unit, price: line.unit_price, vat: line.vat_rate, account: line.account_id || '' }));
  }
  if (!editingDirectOrder) addLine();
  const requestMsg = h('span', { className: 'msg', role: 'status' });
  const requestForm = h('form', { className: 'card' }, h('h3', {}, editingDirectOrder ? `Edit purchase order · ${editingDirectOrder.po_no}` : 'New purchase order'), h('p', {}, editingDirectOrder ? 'Only an approved direct PO with no receiving or active bill can be edited. The change is recalculated and audited.' : 'This order is available immediately for receiving. No purchase-request approval step is required.'), h('div', { className: 'grid' }, vl, bl, rl, nl), linesBox,
    h('button', { type: 'button', onclick: () => addLine() }, '+ Add line'), totalBox, h('div', { className: 'bar' }, h('button', { className: 'main' }, editingDirectOrder ? 'Save PO edit' : 'Save purchase order'), editingDirectOrder ? h('button', { type: 'button', onclick: () => { procurementOrderEdit = null; draw(); } }, 'Cancel edit') : '', requestMsg));
  requestForm.onsubmit = async e => {
    e.preventDefault(); requestMsg.textContent = 'Saving…'; requestForm.querySelector('button.main').disabled = true;
    try {
      const lines = lineRows.map(x => ({ item_label: x.item.value.trim(), description: x.description.value.trim(), quantity: +x.qty.value, unit: x.unit.value.trim() || 'each', unit_price: +x.price.value, vat_rate: +x.vat.value, account_id: x.account.value || null }));
      if (!lines.length || lines.some(x => !x.item_label || !(x.quantity > 0) || !(x.unit_price >= 0))) throw new Error('Every line needs an item, positive quantity and a non-negative estimated unit price.');
      if (!vendor.value) throw new Error('Choose a vendor for the purchase order.');
      if (editingDirectOrder) {
        ok(await sb.schema('procurement').rpc('update_purchase_order_direct', { p_order_id: editingDirectOrder.id, p_branch_id: branch.value || null, p_required_by: required.value || null, p_notes: notes.value.trim(), p_lines: lines }));
        procurementOrderEdit = null; requestMsg.textContent = 'Purchase order edit saved.';
      } else {
        ok(await sb.schema('procurement').rpc('create_purchase_order_direct', { p_vendor_id: +vendor.value, p_branch_id: branch.value || null, p_ordered_on: today(), p_required_by: required.value || null, p_notes: notes.value.trim(), p_lines: lines }));
        requestMsg.textContent = 'Purchase order saved.';
      }
      await loadProcurement(); draw();
    } catch (e) { requestMsg.textContent = e.message || String(e); requestForm.querySelector('button.main').disabled = false; }
  };

  const [dvl, directBillVendor] = coreSelect('Vendor', vendorOptions), [dbl, directBillBranch] = coreSelect('Branch attribution', branchOptions), [dil, directBillInvoice] = field('Vendor invoice no.'), [ddl, directBillDate] = field('Invoice date', 'date'), [dul, directBillDue] = field('Due date', 'date'), [dnl, directBillNotes] = field('Bill notes');
  directBillDate.value = today();
  const directBillLinesBox = h('div', {}), directBillTotalBox = h('p', { className: 'erp-impact' }), directBillPreview = h('div'), directBillLineRows = [];
  const refreshDirectBillPreview = () => {
    const branchLabel = directBillBranch.value ? directBillBranch.options[directBillBranch.selectedIndex].text : 'Company-wide';
    const fallback = erpLedger.accounts.find(a => a.active && a.code === 'ERP-610000'), vatAccount = erpLedger.accounts.find(a => a.active && a.code === 'ERP-117000'), payable = erpLedger.accounts.find(a => a.active && a.code === 'ERP-210000');
    const lines = [], sub = sum(directBillLineRows.map(x => (+x.qty.value || 0) * (+x.price.value || 0))), vat = sum(directBillLineRows.map(x => (+x.qty.value || 0) * (+x.price.value || 0) * (+x.vat.value || 0) / 100));
    directBillLineRows.forEach(x => {
      const net = (+x.qty.value || 0) * (+x.price.value || 0), account = erpLedger.accounts.find(a => String(a.id) === String(x.account.value)) || fallback;
      if (net) lines.push({ account, source: account ? account.source_category || account.code : 'Unmapped bill line', debit: net, credit: 0, memo: x.item.value, branch: branchLabel });
    });
    if (vat) lines.push({ account: vatAccount, source: 'ERP:input_vat', debit: vat, credit: 0, memo: 'Input VAT', branch: branchLabel });
    if (sub + vat) lines.push({ account: payable, source: 'ERP:trade_payables', debit: 0, credit: sub + vat, memo: 'Vendor payable', branch: branchLabel });
    directBillPreview.replaceChildren(lines.length ? postingImpactPreview('Direct bill posting', lines, 'Item lines debit their linked account; unlinked lines use ERP-610000. Input VAT is debited to ERP-117000 and the vendor payable is credited to ERP-210000.') : h('p', { className: 'erp-impact' }, 'Add a bill line and amount to see the mapped ERP accounts and before / after balances.'));
  };
  const recalcDirectBill = () => {
    const sub = sum(directBillLineRows.map(x => (+x.qty.value || 0) * (+x.price.value || 0))), vat = sum(directBillLineRows.map(x => (+x.qty.value || 0) * (+x.price.value || 0) * (+x.vat.value || 0) / 100));
    directBillTotalBox.textContent = `Subtotal AED ${money(sub)} · VAT AED ${money(vat)} · Total AED ${money(sub + vat)}`;
    refreshDirectBillPreview();
  };
  const addDirectBillLine = seed => {
    const [ql, qty] = field('Quantity', 'number'), [ul, unit] = unitField(), [pl, price] = field('Unit price', 'number'), [dl, description] = field('Description'), [tl, vat] = coreSelect('VAT %', [['5', '5%'], ['0', '0%']]), [al, account] = coreSelect('Posting account', accountOptions);
    let lineDetails;
    const codingHint = h('span', { className: 'msg' }, 'Item-linked account maps automatically; expand details for VAT or direct account coding.');
    const linkedAccount = found => {
      const code = found?.posting_account_code || (/etisalat/i.test(item?.value || '') ? 'LEG-91BFDA92E5' : '');
      return code ? erpLedger.accounts.find(a => a.active && (String(a.code) === String(code) || same(a.name, code))) : null;
    };
    const applyItemAccount = found => {
      const mapped = linkedAccount(found);
      account.value = mapped?.id || '';
      al.hidden = !!found;
      al.title = found ? (mapped ? `Linked automatically to ${mapped.code} · ${mapped.name}` : 'This item has no linked ERP account. Map it in Item Master before saving.') : '';
      codingHint.textContent = found ? (mapped ? `Linked account · ${mapped.code} · ${mapped.name}` : 'Item selected · map its ERP account in Item Master before saving.') : 'Custom line · expand details to choose a posting account.';
      if (lineDetails) lineDetails.open = !found;
    };
    const [il, item] = itemField('Item / service', unit, price, applyItemAccount);
    setValues([[item, seed?.item], [description, seed?.description], [qty, seed?.qty || 1], [unit, seed?.unit || 'each'], [price, seed?.price], [vat, String(seed?.vat ?? 5)], [account, seed?.account || '']]);
    const found = activeItems.find(x => same(x.name, item.value)); if (found && item.masterPicker) item.masterPicker.value = found.id; applyItemAccount(found || null);
    const foundUnit = approvedUoms.find(x => same(x.name, unit.value)); if (foundUnit && unit.masterPicker) unit.masterPicker.value = foundUnit.name;
    const line = { item, description, qty, unit, price, vat, account, lineId: seed?.purchase_order_line_id || null }, remove = h('button', { type: 'button', className: 'chip', onclick: () => { directBillLineRows.splice(directBillLineRows.indexOf(line), 1); card.remove(); recalcDirectBill(); } }, 'Remove line');
    remove.classList.add('danger-chip');
    lineDetails = lineExtras(dl, tl, al, !found, 'Description, VAT and direct account coding');
    const card = h('div', { className: 'procurement-line-card' }, h('div', { className: 'procurement-line-head' }, h('strong', {}, 'Bill line'), codingHint), h('div', { className: 'grid procurement-line-grid' }, il, ql, ul, pl), lineDetails, h('div', { className: 'procurement-line-actions' }, remove));
    [qty, price, vat, account].forEach(x => { x.oninput = recalcDirectBill; x.onchange = recalcDirectBill; });
    directBillLineRows.push(line); directBillLinesBox.append(card); recalcDirectBill();
  };
  const editingDirectBill = procurementBillEdit && vendorBills.find(b => String(b.id) === String(procurementBillEdit.id));
  if (editingDirectBill) {
    const sourceLines = vendorBillLines.filter(x => String(x.vendor_bill_id) === String(editingDirectBill.id));
    const poLines = purchaseOrderLines.filter(x => String(x.purchase_order_id) === String(editingDirectBill.purchase_order_id));
    directBillVendor.value = String(editingDirectBill.vendor_id || ''); directBillVendor.disabled = true; directBillBranch.value = editingDirectBill.branch_id || ''; directBillInvoice.value = editingDirectBill.invoice_no || '';
    directBillDate.value = editingDirectBill.invoice_date || today(); directBillDue.value = editingDirectBill.due_date || ''; directBillNotes.value = editingDirectBill.notes || '';
    sourceLines.forEach(line => { const po = poLines.find(x => String(x.id) === String(line.purchase_order_line_id)); addDirectBillLine({ purchase_order_line_id: line.purchase_order_line_id, item: line.item_label, description: po?.description || '', qty: line.quantity, unit: line.unit, price: line.unit_price, vat: line.vat_rate, account: line.account_id || '' }); });
  } else addDirectBillLine();
  const directBillMsg = h('span', { className: 'msg', role: 'status' });
  const directBillForm = h('form', { className: 'card' }, h('h3', {}, editingDirectBill ? `Edit ERP bill · ${editingDirectBill.invoice_no}` : 'Enter bill directly'), h('p', {}, editingDirectBill ? 'Only submitted or approved, unposted bills can be edited. The full bill header and line coding will be recalculated and audited.' : 'Use this route when there is no purchase order or receiving step. The bill is saved ready for controlled ledger posting.'), h('div', { className: 'grid' }, dvl, dbl, dil, ddl, dul, dnl), directBillLinesBox,
    h('button', { type: 'button', onclick: () => addDirectBillLine() }, '+ Add line'), directBillTotalBox, directBillPreview, h('div', { className: 'bar' }, h('button', { className: 'main' }, editingDirectBill ? 'Save bill edit' : 'Save direct bill'), editingDirectBill ? h('button', { type: 'button', onclick: () => { procurementBillEdit = null; draw(); } }, 'Cancel edit') : '', directBillMsg));
  directBillForm.onsubmit = async e => {
    e.preventDefault(); directBillMsg.textContent = 'Saving…'; directBillForm.querySelector('button.main').disabled = true;
    try {
      const lines = directBillLineRows.map(x => {
        const selected = activeItems.find(i => String(i.id) === String(x.item.masterPicker?.value));
        const mapped = selected?.posting_account_code ? erpLedger.accounts.find(a => a.active && (String(a.code) === String(selected.posting_account_code) || same(a.name, selected.posting_account_code))) : null;
        if (selected && !mapped) throw new Error(`Map ${selected.name} to an ERP account in Item Master before saving this bill.`);
        return { purchase_order_line_id: x.lineId || null, item_label: x.item.value.trim(), description: x.description.value.trim(), quantity: +x.qty.value, unit: x.unit.value.trim() || 'each', unit_price: +x.price.value, vat_rate: +x.vat.value, account_id: mapped?.id || x.account.value || null };
      });
      if (!directBillVendor.value || !directBillInvoice.value.trim()) throw new Error('Choose a vendor and enter the vendor invoice number.');
      if (!lines.length || lines.some(x => !x.item_label || !(x.quantity > 0) || !(x.unit_price >= 0))) throw new Error('Every bill line needs an item, positive quantity and a non-negative unit price.');
      if (editingDirectBill) {
        ok(await sb.schema('procurement').rpc('update_vendor_bill', { p_bill_id: editingDirectBill.id, p_branch_id: directBillBranch.value || null, p_invoice_no: directBillInvoice.value.trim(), p_invoice_date: directBillDate.value || today(), p_due_date: directBillDue.value || null, p_notes: directBillNotes.value.trim(), p_lines: lines }));
        procurementBillEdit = null; directBillMsg.textContent = 'Bill edit saved.';
      } else {
        ok(await sb.schema('procurement').rpc('create_vendor_bill_direct', { p_vendor_id: +directBillVendor.value, p_branch_id: directBillBranch.value || null, p_invoice_no: directBillInvoice.value.trim(), p_invoice_date: directBillDate.value || today(), p_due_date: directBillDue.value || null, p_notes: directBillNotes.value.trim(), p_lines: lines }));
        directBillMsg.textContent = 'Direct bill saved.';
      }
      await loadProcurement(); draw();
    } catch (e) { directBillMsg.textContent = e.message || String(e); directBillForm.querySelector('button.main').disabled = false; }
  };

  const [pvl, priceVendor] = coreSelect('Vendor', vendorOptions.filter(x => x[0])), [pul, priceUnit] = unitField(), [ppl, priceValue] = field('Unit price', 'number'), [pil, priceItem] = itemField('Item / service', priceUnit, priceValue), [pdl, validFrom] = field('Valid from', 'date'), [psl, sourceRef] = field('Quote / source reference');
  validFrom.value = today(); priceUnit.value = 'each';
  const priceMsg = h('span', { className: 'msg', role: 'status' });
  const priceForm = h('form', { className: 'card' }, h('h3', {}, 'Record vendor price'), h('p', {}, 'Keep historical quotes and negotiated rates. These records do not create inventory.'), h('div', { className: 'grid' }, pvl, pil, pul, ppl, pdl, psl), h('div', { className: 'bar' }, h('button', { className: 'main' }, 'Save price evidence'), priceMsg));
  priceForm.onsubmit = async e => {
    e.preventDefault(); priceMsg.textContent = 'Saving…'; priceForm.querySelector('button.main').disabled = true;
    try {
      if (!priceVendor.value || !priceItem.value.trim() || !(+priceValue.value >= 0)) throw new Error('Choose a vendor, item and non-negative unit price.');
      ok(await sb.schema('procurement').from('vendor_price_history').insert({ vendor_id: +priceVendor.value, item_label: priceItem.value.trim(), unit: priceUnit.value.trim() || 'each', unit_price: +priceValue.value, valid_from: validFrom.value || today(), quoted_on: today(), source_ref: sourceRef.value.trim() || null, created_by: me || null }));
      priceMsg.textContent = 'Price evidence saved.'; await loadProcurement(); draw();
    } catch (e) { priceMsg.textContent = e.message || String(e); priceForm.querySelector('button.main').disabled = false; }
  };

  const vendorName = id => (suppliers || []).find(x => String(x.id) === String(id))?.name || (id ? `Vendor ${id}` : 'No vendor');
  const matchForOrder = id => matchRows.find(x => x.purchase_order_id === id);
  const billForOrder = id => vendorBills.find(x => x.purchase_order_id === id && !['rejected', 'cancelled', 'void'].includes(x.status));
  const matchForBill = id => billMatchRows.find(x => x.vendor_bill_id === id);
  const receivedForLine = id => goodsReceiptLines.filter(x => x.purchase_order_line_id === id).reduce((n, x) => n + (+x.quantity_received || 0), 0);
  const billedForLine = id => vendorBillLines.filter(x => x.purchase_order_line_id === id && vendorBills.find(b => b.id === x.vendor_bill_id && !['rejected', 'cancelled', 'void'].includes(b.status))).reduce((n, x) => n + (+x.quantity || 0), 0);
  const priceRows = erpProcurement.prices.map(p => ({ ...p, vendorName: vendorName(p.vendor_id) }));
  const receiveBox = h('div', { id: 'procurement-receipt-editor', className: 'card' }, h('p', { className: 'msg' }, 'Select Receive on an approved purchase order to record goods received.'));
  const openReceipt = order => {
    if (order.status !== 'approved') return alert('The purchase order must be approved before goods can be received.');
    const lines = purchaseOrderLines.filter(x => x.purchase_order_id === order.id).map(x => ({ row: x, outstanding: Math.max(0, (+x.quantity || 0) - receivedForLine(x.id)) })).filter(x => x.outstanding > 0);
    if (!lines.length) return alert('This purchase order is already fully received.');
    const [dl, receivedOn] = field('Received on', 'date'), [nl, notes] = field('Delivery note / comments');
    receivedOn.value = today();
    const fields = lines.map(({ row, outstanding }) => { const [l, input] = field(`${row.item_label} · outstanding ${outstanding} ${row.unit}`, 'number'); input.step = '0.001'; input.value = outstanding; return { row, input, field: l }; });
    const msg = h('span', { className: 'msg', role: 'status' });
    const f = h('form', { className: 'card' }, h('h3', {}, `Receive against ${order.po_no}`), h('p', {}, 'Only the quantity entered is received; the remaining quantity stays outstanding for a later delivery.'), h('div', { className: 'grid' }, dl, nl, ...fields.map(x => x.field)), h('div', { className: 'bar' }, h('button', { className: 'main' }, 'Confirm goods received'), msg));
    f.onsubmit = async e => { e.preventDefault(); msg.textContent = 'Saving…'; f.querySelector('button.main').disabled = true; try { const linesPayload = fields.filter(x => +x.input.value > 0).map(x => ({ purchase_order_line_id: x.row.id, quantity_received: +x.input.value })); if (!linesPayload.length) throw new Error('Enter at least one received quantity.'); ok(await sb.schema('procurement').rpc('create_goods_receipt', { p_purchase_order_id: order.id, p_received_on: receivedOn.value || today(), p_notes: notes.value.trim(), p_lines: linesPayload })); await loadProcurement(); draw(); } catch (e2) { msg.textContent = e2.message || String(e2); f.querySelector('button.main').disabled = false; } };
    receiveBox.replaceWith(f); f.id = 'procurement-receipt-editor'; f.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };
  const openBill = order => {
    if (order.status !== 'approved') return alert('The purchase order must be approved before it can be billed.');
    const existing = billForOrder(order.id); if (existing) return alert(`This order already has an active bill: ${existing.invoice_no}.`);
    const lines = purchaseOrderLines.filter(x => x.purchase_order_id === order.id).map(x => ({ row: x, outstanding: Math.max(0, receivedForLine(x.id) - billedForLine(x.id)) })).filter(x => x.outstanding > 0);
    if (!lines.length) return alert('No confirmed goods receipt quantity is available to bill.');
    const [il, invoice] = field('Vendor invoice number'), [dl, invoiceDate] = field('Invoice date', 'date'), [ul, dueDate] = field('Due date', 'date'), [nl, notes] = field('Bill notes');
    invoiceDate.value = today();
    const fields = lines.map(({ row, outstanding }) => { const [l, input] = field(`${row.item_label} · billable ${outstanding} ${row.unit}`, 'number'); input.step = '0.001'; input.value = outstanding; return { row, input, field: l, outstanding }; });
    const msg = h('span', { className: 'msg', role: 'status' });
    const f = h('form', { className: 'card' }, h('h3', {}, `Capture bill for ${order.po_no}`), h('p', {}, 'The invoice can only include quantities already confirmed on goods receipts. Save it, then post it to the ledger from the bill register.'), h('div', { className: 'grid' }, il, dl, ul, nl, ...fields.map(x => x.field)), h('div', { className: 'bar' }, h('button', { className: 'main' }, 'Save PO-linked bill'), msg));
    f.onsubmit = async e => { e.preventDefault(); msg.textContent = 'Saving…'; f.querySelector('button.main').disabled = true; try { if (!invoice.value.trim()) throw new Error('Enter the vendor invoice number.'); const linesPayload = fields.filter(x => +x.input.value > 0).map(x => ({ purchase_order_line_id: x.row.id, quantity: +x.input.value, unit_price: +x.row.unit_price, vat_rate: +x.row.vat_rate, account_id: x.row.account_id || null })); if (!linesPayload.length) throw new Error('Enter at least one bill quantity.'); ok(await sb.schema('procurement').rpc('create_vendor_bill', { p_purchase_order_id: order.id, p_invoice_no: invoice.value.trim(), p_invoice_date: invoiceDate.value || today(), p_due_date: dueDate.value || null, p_notes: notes.value.trim(), p_lines: linesPayload })); await Promise.all([loadProcurement(), loadCore()]); draw(); } catch (e2) { msg.textContent = e2.message || String(e2); f.querySelector('button.main').disabled = false; } };
    const target = main.querySelector('#procurement-bill-editor'); target.replaceWith(f); f.id = 'procurement-bill-editor'; f.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };
  const editErpOrder = o => { if (o.request_id || o.status !== 'approved') return alert('Only approved direct purchase orders without an approval request can be edited.'); if (goodsReceipts.some(g => String(g.purchase_order_id) === String(o.id) && g.status !== 'cancelled')) return alert('This purchase order has receiving evidence and cannot be edited.'); if (billForOrder(o.id)) return alert('This purchase order has an active vendor bill and cannot be edited.'); procurementOrderEdit = o; procVendorId = String(o.vendor_id || ''); procureMode = 'po'; draw(); };
  const orderRows = purchaseOrders.map(o => { const match = matchForOrder(o.id), activeBill = billForOrder(o.id), canEdit = o.status === 'approved' && !o.request_id && !goodsReceipts.some(g => String(g.purchase_order_id) === String(o.id) && g.status !== 'cancelled') && !activeBill; return { ...o, vendorName: vendorName(o.vendor_id), branch: branchName(o.branch_id), receiptState: match?.receipt_state || 'No lines', received: `${money(match?.received_qty || 0)} / ${money(match?.ordered_qty || 0)}`, state: h('span', { className: 'status-badge ' + (o.status === 'approved' ? 'good' : o.status === 'rejected' || o.status === 'cancelled' ? 'muted' : 'warn') }, o.status), action: h('div', { className: 'row-actions' }, canEdit ? h('button', { type: 'button', onclick: () => editErpOrder(o) }, 'Edit') : '', o.status === 'approved' ? h('button', { type: 'button', onclick: () => openReceipt(o) }, 'Receive') : '', o.status === 'approved' && !activeBill ? h('button', { type: 'button', onclick: () => openBill(o) }, 'Capture bill') : '', h('button', { type: 'button', onclick: () => openErpAttachments('procurement', 'purchase_orders', o.id, `Documents · ${o.po_no}`) }, 'Documents')) }; });
  const billRows = vendorBills.map(b => { const match = matchForBill(b.id); const post = b.status === 'approved' ? h('button', { type: 'button', onclick: async () => { if (!confirm(`Post ${b.invoice_no} to Accounts Payable and the ledger?`)) return; try { ok(await sb.schema('acct').rpc('post_vendor_bill', { p_bill_id: b.id })); await Promise.all([loadProcurement(), loadJournal()]); draw(); } catch (e) { alert(e.message || String(e)); } } }, 'Post to ledger') : b.status === 'posted' ? h('span', { className: 'status-badge good' }, 'Posted') : ''; const edit = ['submitted', 'approved'].includes(b.status) ? h('button', { type: 'button', onclick: () => { procurementOrderEdit = null; procurementBillEdit = b; procVendorId = String(b.vendor_id); procureMode = 'bill'; draw(); } }, 'Edit') : ''; return { ...b, vendorName: vendorName(b.vendor_id), branch: branchName(b.branch_id), matchState: match?.match_state || 'Not matched', state: h('span', { className: 'status-badge ' + (b.status === 'approved' || b.status === 'posted' ? 'good' : b.status === 'rejected' || b.status === 'cancelled' || b.status === 'void' ? 'muted' : 'warn') }, b.status), action: h('div', { className: 'row-actions' }, edit, post, h('button', { type: 'button', onclick: () => openErpAttachments('procurement', 'vendor_bills', b.id, `Documents · ${b.invoice_no}`) }, 'Documents')) }; });
  const editingBill = paymentEdit ? vendorBills.find(b => String(b.id) === String(paymentEdit.vendor_bill_id)) : null;
  const billPaymentOptions = paymentStatusRows.filter(x => vendorBills.some(b => b.id === x.vendor_bill_id && b.status === 'posted') && (+x.outstanding_amount > 0 || String(x.vendor_bill_id) === String(paymentEdit?.vendor_bill_id))).map(x => [x.vendor_bill_id, `${x.invoice_no} · outstanding AED ${money(x.outstanding_amount)}${String(x.vendor_bill_id) === String(paymentEdit?.vendor_bill_id) ? ' · editing allocation' : ''}`]);
  if (editingBill && !billPaymentOptions.some(x => String(x[0]) === String(editingBill.id))) billPaymentOptions.push([editingBill.id, `${editingBill.invoice_no} · editing allocation`]);
  const bankPaymentOptions = (bank || []).filter(x => +x.money_out > 0).map(x => [String(x.id), `${nice(x.day)} · ${x.account || 'Bank'} · AED ${money(x.money_out)}${x.ref ? ` · ${x.ref}` : ''}`]);
  const chequePaymentOptions = (cheques || []).filter(x => +x.amount > 0 && !['Returned', 'Cancelled'].includes(x.status)).map(x => [String(x.id), `${nice(x.day)} · cheque ${x.cheque_no || x.id} · AED ${money(x.amount)}`]);
  const [pbl, paymentBill] = coreSelect('Posted vendor bill', [['', 'Choose a bill'], ...billPaymentOptions]), [ptl, paymentType] = coreSelect('Payment source', [['bank', 'Bank transaction'], ['cheque', 'Cheque']]), [pbn, paymentBank] = coreSelect('Bank transaction', [['', 'Choose a bank transaction'], ...bankPaymentOptions]), [pcl, paymentCheque] = coreSelect('Cheque', [['', 'Choose a cheque'], ...chequePaymentOptions]), [pal, paymentAmount] = field('Amount allocated', 'number'), [pml, paymentDate] = field('Paid on', 'date'), [pnl, paymentNotes] = field('Allocation notes');
  paymentDate.value = paymentEdit?.paid_on || today();
  if (paymentEdit) {
    paymentBill.value = String(paymentEdit.vendor_bill_id || '');
    paymentType.value = paymentEdit.bank_id ? 'bank' : 'cheque';
    paymentBank.value = paymentEdit.bank_id ? String(paymentEdit.bank_id) : '';
    paymentCheque.value = paymentEdit.cheque_id ? String(paymentEdit.cheque_id) : '';
    paymentAmount.value = paymentEdit.amount || '';
    paymentNotes.value = paymentEdit.notes || '';
  }
  const paymentMsg = h('span', { className: 'msg', role: 'status' });
  const paymentForm = h('form', { className: 'card' }, h('h3', {}, paymentEdit ? 'Edit vendor payment allocation' : 'Allocate a vendor payment'), h('p', {}, paymentEdit ? 'Saving an edit voids the prior allocation with an audit trail, then creates the corrected allocation.' : 'Link a bank outflow or cheque to a posted bill. The same payment can be split across bills, but the database prevents over-allocation.'), h('div', { className: 'grid' }, pbl, ptl, pbn, pcl, pal, pml, pnl), h('div', { className: 'bar' }, h('button', { className: 'main' }, paymentEdit ? 'Save payment edit' : 'Allocate payment'), paymentEdit ? h('button', { type: 'button', onclick: () => { paymentEdit = null; draw(); } }, 'Cancel edit') : '', paymentMsg));
  const updatePaymentSource = () => { pbn.style.display = paymentType.value === 'bank' ? '' : 'none'; pcl.style.display = paymentType.value === 'cheque' ? '' : 'none'; };
  paymentType.onchange = updatePaymentSource; updatePaymentSource();
  paymentForm.onsubmit = async e => { e.preventDefault(); paymentMsg.textContent = 'Saving…'; paymentForm.querySelector('button.main').disabled = true; try { if (!paymentBill.value || !(+paymentAmount.value > 0)) throw new Error('Choose a bill and enter a positive amount.'); if (paymentEdit) { ok(await sb.schema('fin').rpc('void_bill_payment', { p_allocation_id: paymentEdit.id, p_reason: 'Edited by user' })); } ok(await sb.schema('fin').rpc('allocate_bill_payment', { p_vendor_bill_id: paymentBill.value, p_bank_id: paymentType.value === 'bank' && paymentBank.value ? +paymentBank.value : null, p_cheque_id: paymentType.value === 'cheque' && paymentCheque.value ? +paymentCheque.value : null, p_paid_on: paymentDate.value || today(), p_amount: +paymentAmount.value, p_notes: paymentNotes.value.trim() })); paymentEdit = null; await loadProcurement(); draw(); } catch (e2) { paymentMsg.textContent = e2.message || String(e2); paymentForm.querySelector('button.main').disabled = false; } };
   const paymentRows = paymentAllocations.map(a => { const b = vendorBills.find(x => x.id === a.vendor_bill_id); const bankRow = (bank || []).find(x => String(x.id) === String(a.bank_id)); const chequeRow = (cheques || []).find(x => String(x.id) === String(a.cheque_id)); const posted = !!a.posted_journal_id; const actions = a.status === 'allocated' ? h('div', { className: 'row-actions' }, h('button', { type: 'button', onclick: () => { paymentEdit = a; procVendorId = b?.vendor_id ? String(b.vendor_id) : procVendorId; draw(); } }, 'Edit'), posted ? h('span', { className: 'status-badge good' }, 'Posted') : h('button', { type: 'button', onclick: async () => { if (!confirm(`Post this payment for ${b?.invoice_no || 'the vendor bill'} to the ledger?`)) return; try { ok(await sb.schema('acct').rpc('post_bill_payment', { p_allocation_id: a.id })); await Promise.all([loadProcurement(), loadJournal()]); draw(); } catch (e) { alert(e.message || String(e)); } } }, 'Post to ledger'), h('button', { type: 'button', onclick: async () => { const reason = prompt('Reason for voiding this payment allocation:'); if (!reason?.trim()) return; try { ok(await sb.schema('fin').rpc('void_bill_payment', { p_allocation_id: a.id, p_reason: reason.trim() })); await Promise.all([loadProcurement(), loadJournal()]); draw(); } catch (e) { alert(e.message || String(e)); } } }, 'Void')) : ''; return { ...a, invoice: b?.invoice_no || a.vendor_bill_id, source: bankRow ? `Bank · ${bankRow.ref || bankRow.account || bankRow.id}` : chequeRow ? `Cheque · ${chequeRow.cheque_no || chequeRow.id}` : 'Payment source', state: h('span', { className: 'status-badge ' + (a.status === 'allocated' ? 'good' : 'muted') }, a.status), journal: a.posted_journal_id ? 'Linked' : 'Pending', action: actions }; });
  const billEditor = h('div', { id: 'procurement-bill-editor', className: 'card' }, h('p', { className: 'msg' }, 'Select Capture bill on an approved purchase order with confirmed receipts. Direct bills can be entered from the workflow switcher above.'));
  const [wvl, workspaceVendor] = coreSelect('Vendor history', [['', 'Choose a vendor to open its workspace'], ...vendorOptions.filter(x => x[0])]);
  workspaceVendor.value = procVendorId || '';
  workspaceVendor.onchange = () => { procVendorId = workspaceVendor.value; paymentEdit = null; draw(); };
  const selectedProcVendor = (suppliers || []).find(x => String(x.id) === String(procVendorId));
  const vendorWorkspace = h('details', { className: 'card vendor-panel', open: !!selectedProcVendor }, h('summary', {}, selectedProcVendor ? `Vendor workspace · ${selectedProcVendor.name}` : 'Vendor workspace'), h('div', { className: 'grid' }, wvl), selectedProcVendor ? vendorErpHistory(selectedProcVendor) : h('p', { className: 'msg' }, 'Choose a vendor to see its complete PO, bill, payment, credit-note and historical activity history here.'));
  const orderTotal = sum(purchaseOrders.map(x => x.total_amount));
  const outstandingTotal = sum(paymentStatusRows.map(x => x.outstanding_amount));
  const kpis = h('div', { className: 'grid kpi-grid' },
    h('div', { className: 'card' }, h('span', { className: 'eyebrow' }, 'PURCHASE ORDERS'), h('div', { className: 'big' }, `${purchaseOrders.length}`), h('p', {}, `AED ${money(orderTotal)} committed`)),
    h('div', { className: 'card' }, h('span', { className: 'eyebrow' }, 'GOODS RECEIPTS'), h('div', { className: 'big' }, `${goodsReceipts.length}`), h('p', {}, 'Confirmed deliveries')),
    h('div', { className: 'card' }, h('span', { className: 'eyebrow' }, 'VENDOR BILLS'), h('div', { className: 'big' }, `${vendorBills.length}`), h('p', {}, 'Direct and PO-linked')),
    h('div', { className: 'card' }, h('span', { className: 'eyebrow' }, 'OUTSTANDING'), h('div', { className: 'big' }, `AED ${money(outstandingTotal)}`), h('p', {}, 'Posted bills still payable')));
  const masterTabs = h('div', { className: 'procurement-master-tabs' },
    h('div', {}, h('span', { className: 'eyebrow' }, 'Master data'), h('h3', {}, 'Items and units'), h('p', { className: 'msg' }, 'Shared with Petty Cash. This controls costing, packing and naming; it does not track stock quantities.')),
    h('div', { className: 'procurement-switcher' },
      h('button', { type: 'button', className: procurementMasterMode === 'items' ? 'on' : '', onclick: () => { procurementMasterMode = 'items'; uomEdit = null; draw(); } }, `Item Master · ${activeItems.length}`),
      h('button', { type: 'button', className: procurementMasterMode === 'uoms' ? 'on' : '', onclick: () => { procurementMasterMode = 'uoms'; itemEdit = null; draw(); } }, `UOM Master · ${approvedUoms.length}`)));
  const itemMasterPanel = h('section', { className: 'procurement-master-workspace' }, masterTabs, ...(procurementMasterMode === 'uoms' ? uomMasterScreen() : itemScreen()));
  const reportLinks = h('div', { className: 'card procurement-report-links' },
    h('div', {}, h('span', { className: 'eyebrow' }, 'Procurement reporting'), h('h3', {}, 'See the full purchasing picture'), h('p', {}, 'Open a filtered report for vendor spend, item consumption, account coding, payables, ageing or purchase-order commitments.')),
    h('div', { className: 'bar' }, ...[['erpprocvendor', 'Spend by vendor'], ['erpprocitem', 'Spend by item'], ['erpprocaccount', 'Spend by account'], ['erpprocpayables', 'Payables'], ['erpap', 'Ageing'], ['erpprocpo', 'PO register']].map(([id, label]) => h('button', { type: 'button', onclick: () => { repId = id; tab = 'Reports'; draw(); } }, label))));
  const workflowTabs = h('div', { className: 'procurement-switcher' },
    h('button', { type: 'button', className: procureMode === 'po' ? 'on' : '', onclick: () => { procureMode = 'po'; procurementBillEdit = null; draw(); } }, 'Purchase order'),
    h('button', { type: 'button', className: procureMode === 'bill' ? 'on' : '', onclick: () => { procureMode = 'bill'; procurementOrderEdit = null; draw(); } }, 'Direct bill'));
  const orderHeading = h('div', { className: 'section-heading' }, h('div', {}, h('span', { className: 'eyebrow' }, 'Order and receipt control'), h('h3', {}, 'Purchase orders'), h('p', {}, 'Create direct POs, receive partial deliveries, and trace PO-linked bills against confirmed receipts.')));
  const billHeading = h('div', { className: 'section-heading' }, h('div', {}, h('span', { className: 'eyebrow' }, 'Payables control'), h('h3', {}, 'Vendor bills and posting'), h('p', {}, 'Review direct and PO-linked bills, then post approved bills to Accounts Payable.')));
  const paymentHeading = h('div', { className: 'section-heading' }, h('div', {}, h('span', { className: 'eyebrow' }, 'Settlement control'), h('h3', {}, 'Payments allocated to bills'), h('p', {}, 'Use existing bank outflows or cheques as evidence. Allocation is reversible and never deletes the source transaction.')));
  const priceHeading = h('div', { className: 'section-heading' }, h('div', {}, h('span', { className: 'eyebrow' }, 'Price history'), h('h3', {}, 'Vendor price evidence'), h('p', {}, 'Compare historical quotes and negotiated rates before placing the next order.')));
  const poRegister = h('section', { className: 'procurement-register' }, orderHeading,
    orderRows.length ? table([['PO', r => r.po_no], ['Vendor', r => r.vendorName], ['Branch', r => r.branch], ['Total', r => money(r.total_amount), 1], ['Received', r => r.received], ['Receipt state', r => r.receiptState], ['Status', r => r.state], ['', r => r.action]], orderRows) : h('p', { className: 'msg' }, 'No purchase orders yet. Use the form above to place one directly.'));
  const billRegister = h('section', { className: 'procurement-register' }, billHeading,
    billRows.length ? table([['Invoice', r => r.invoice_no], ['Vendor', r => r.vendorName], ['Invoice date', r => nice(r.invoice_date)], ['Due', r => r.due_date ? nice(r.due_date) : '—'], ['Total', r => money(r.total_amount), 1], ['Match', r => r.matchState], ['Status', r => r.state], ['', r => r.action]], billRows) : h('p', { className: 'msg' }, 'No vendor bills captured yet.'));
  const workflowHead = h('div', { className: 'procurement-workflow-head' }, h('div', {}, h('span', { className: 'eyebrow' }, 'Procurement workflow'), h('h3', {}, 'Create a purchase order or capture a bill'), h('p', {}, 'Choose one workflow. The active form and its register stay together so the next action is always clear.')));
  const workflowShell = h('section', { className: 'procurement-workflow-shell' }, workflowHead, workflowTabs, ...(procureMode === 'po' ? [requestForm, poRegister, receiveBox, billEditor] : [directBillForm, billRegister]));
  const documentWorkspace = erpAttachmentTarget ? erpAttachmentWorkspace() : null;
  const paymentSection = h('details', { className: 'card procurement-secondary', open: false }, h('summary', {}, 'Payments and Accounts Payable'), paymentHeading, paymentForm,
    paymentStatusRows.length ? table([['Invoice', r => r.invoice_no], ['Total', r => money(r.total_amount), 1], ['Paid', r => money(r.paid_amount), 1], ['Outstanding', r => money(r.outstanding_amount), 1], ['State', r => r.payment_state]], paymentStatusRows.filter(r => vendorBills.some(b => b.id === r.vendor_bill_id))) : h('p', { className: 'msg' }, 'No posted bills are available for payment allocation.'),
    paymentRows.length ? table([['Invoice', r => r.invoice], ['Paid on', r => nice(r.paid_on)], ['Source', r => r.source], ['Amount', r => money(r.amount), 1], ['Ledger', r => r.journal], ['Status', r => r.state], ['', r => r.action]], paymentRows) : h('p', { className: 'msg' }, 'No payment allocations yet.'));
  const pricingSection = h('details', { className: 'card procurement-secondary', open: false }, h('summary', {}, 'Vendor price history'), priceForm, priceHeading,
    priceRows.length ? table([['Vendor', r => r.vendorName], ['Item / service', r => r.item_label], ['Unit', r => r.unit], ['Unit price', r => money(r.unit_price), 1], ['Valid from', r => nice(r.valid_from)], ['Source', r => r.source_ref || '—']], priceRows) : h('p', { className: 'msg' }, 'No vendor price evidence yet.'));
  const masterSection = h('details', { className: 'card procurement-secondary', open: !!itemEdit || !!uomEdit }, h('summary', {}, `Item and UOM master · ${activeItems.length} active item(s) · ${approvedUoms.length} active UOM(s)`), itemMasterPanel);
  return [intro, kpis, pdfImportPanel, workflowShell, ...(documentWorkspace ? [documentWorkspace] : []), h('div', { className: 'procurement-supporting' }, masterSection, reportLinks, vendorWorkspace, paymentSection, pricingSection)];
}

const ERP_ACCOUNT_TYPES = [['asset', 'Asset'], ['liability', 'Liability'], ['equity', 'Equity'], ['revenue', 'Revenue'], ['expense', 'Expense'], ['control', 'Control account']];
const ERP_DOCUMENT_TYPES = [['vendor_bill', 'Vendor bill'], ['vendor_payment', 'Vendor payment'], ['bank_receipt', 'Bank receipt'], ['bank_payment', 'Bank payment'], ['sale', 'Daily sales'], ['aggregator_payout', 'Aggregator payout'], ['petty_expense', 'Petty cash expense'], ['payroll', 'Payroll'], ['manual', 'Manual journal']];
const normalBalanceFor = type => ['asset', 'expense'].includes(type) ? 'debit' : 'credit';
function ledgerSaveForm(body, save) {
  const msg = h('span', { className: 'msg', role: 'status' }), button = h('button', { className: 'main' }, 'Save');
  const f = h('form', { className: 'card' }, body, h('div', { className: 'bar' }, button, msg));
  f.onsubmit = async e => {
    e.preventDefault(); button.disabled = true; msg.textContent = 'Saving…';
    try { await save(); await loadLedger(); draw(); }
    catch (err) { msg.textContent = err.message || String(err); button.disabled = false; }
  };
  return f;
}
function erpAccountSetupPanel() {
  const accounts = erpLedger.accounts || [], edit = erpAccountEdit ? accounts.find(a => a.id === erpAccountEdit) : null;
  const [cl, code] = field('Account code'), [nl, name] = field('Account name'), [tl, type] = coreSelect('Account type', ERP_ACCOUNT_TYPES);
  const [pl, parent] = coreSelect('Parent account', [['', 'Top-level account'], ...accounts.filter(a => a.active && a.id !== edit?.id).map(a => [a.id, `${a.code} · ${a.name}`])]);
  const [sl, state] = coreSelect('Status', [['true', 'Active'], ['false', 'Inactive']]), [bl, normal] = field('Normal balance');
  normal.readOnly = true;
  setValues([[code, edit?.code], [name, edit?.name], [type, edit?.account_type || 'expense'], [parent, edit?.parent_id || ''], [state, String(edit?.active !== false)], [normal, edit?.normal_balance || normalBalanceFor(edit?.account_type || 'expense')]]);
  type.onchange = () => { normal.value = normalBalanceFor(type.value); };
  const form = ledgerSaveForm([h('h3', {}, edit ? 'Edit ERP account' : 'Add ERP account'), h('p', { className: 'msg' }, 'Accounts with posted journal lines are never deleted. Deactivate an account when it should no longer be selectable.'), h('div', { className: 'grid' }, cl, nl, tl, pl, sl, bl)], async () => {
    const c = code.value.trim().toUpperCase(), n = name.value.trim();
    if (!c || !n || !type.value) throw new Error('Enter a code, name and account type.');
    if (parent.value === edit?.id) throw new Error('An account cannot be its own parent.');
    const payload = { code: c, name: n, account_type: type.value, normal_balance: normalBalanceFor(type.value), parent_id: parent.value || null, active: state.value === 'true' };
    if (edit) ok(await sb.schema('acct').from('accounts').update(payload).eq('id', edit.id));
    else ok(await sb.schema('acct').from('accounts').insert({ ...payload, company_id: 1 }));
    erpAccountEdit = null;
  });
  const byId = new Map(accounts.map(a => [a.id, a]));
  const path = account => { const names = [], seen = new Set(); let current = account; while (current && !seen.has(current.id)) { seen.add(current.id); names.unshift(`${current.code} · ${current.name}`); current = byId.get(current.parent_id); } return names.join(' / '); };
  const rows = accounts.map(a => ({ ...a, path: path(a), state: h('span', { className: 'status-badge ' + (a.active ? 'good' : 'muted') }, a.active ? 'Active' : 'Inactive'), action: h('button', { type: 'button', onclick: () => { erpAccountEdit = a.id; draw(); } }, 'Edit') })).sort((a, b) => a.path.localeCompare(b.path));
  const panel = h('details', { className: 'card admin-panel', open: !!edit }, h('summary', {}, `ERP chart of accounts · ${accounts.length} account(s)`), form,
    rows.length ? table([['Code', r => r.code], ['Account tree', r => r.path], ['Type', r => r.account_type], ['Normal', r => r.normal_balance], ['Status', r => r.state], ['', r => r.action]], rows) : h('p', { className: 'msg' }, 'No ERP accounts have been configured yet.'));
  return panel;
}
function erpPostingRulesPanel() {
  const accounts = (erpLedger.accounts || []).filter(a => a.active).sort((a, b) => a.code.localeCompare(b.code));
  const rules = erpLedger.postingRules || [], edit = erpPostingRuleEdit ? rules.find(r => r.id === erpPostingRuleEdit) : null;
  const accountOptions = [['', 'Choose account'], ...accounts.map(a => [a.id, `${a.code} · ${a.name}`])];
  const branchOptions = [['', 'All branches'], ...erpCore.branches.filter(b => b.active).map(b => [b.id, b.name])];
  const [dl, documentType] = coreSelect('Document type', ERP_DOCUMENT_TYPES), [nl, ruleName] = field('Rule name'), [dal, debit] = coreSelect('Debit account', accountOptions), [cal, credit] = coreSelect('Credit account', accountOptions), [bl, branch] = coreSelect('Branch scope', branchOptions), [sl, state] = coreSelect('Status', [['true', 'Active'], ['false', 'Inactive']]);
  setValues([[documentType, edit?.document_type || 'vendor_bill'], [ruleName, edit?.rule_name], [debit, edit?.debit_account_id || ''], [credit, edit?.credit_account_id || ''], [branch, edit?.branch_id || ''], [state, String(edit?.active !== false)]]);
  const accountNameById = id => accounts.find(a => String(a.id) === String(id))?.name || 'Choose account';
  const form = ledgerSaveForm([h('h3', {}, edit ? 'Edit posting rule' : 'Add posting rule'), h('p', { className: 'msg' }, 'Rules describe the balanced debit and credit accounts a module will use after approval. Branch-specific rules override the company-wide rule.'), h('div', { className: 'grid' }, dl, nl, dal, cal, bl, sl)], async () => {
    if (!ruleName.value.trim() || !debit.value || !credit.value) throw new Error('Enter a rule name and choose both accounts.');
    if (debit.value === credit.value) throw new Error('Debit and credit accounts must be different.');
    const payload = { document_type: documentType.value, rule_name: ruleName.value.trim(), debit_account_id: debit.value, credit_account_id: credit.value, branch_id: branch.value || null, active: state.value === 'true' };
    if (edit) ok(await sb.schema('acct').from('posting_rules').update(payload).eq('id', edit.id));
    else ok(await sb.schema('acct').from('posting_rules').insert(payload));
    erpPostingRuleEdit = null;
  });
  const rows = rules.map(r => ({ ...r, debit: accountNameById(r.debit_account_id), credit: accountNameById(r.credit_account_id), branch: branchName(r.branch_id), state: h('span', { className: 'status-badge ' + (r.active ? 'good' : 'muted') }, r.active ? 'Active' : 'Inactive'), action: h('button', { type: 'button', onclick: () => { erpPostingRuleEdit = r.id; draw(); } }, 'Edit') }));
  return h('details', { className: 'card admin-panel', open: !!edit }, h('summary', {}, `Posting rules · ${rules.length} configured`), form,
    rows.length ? table([['Document', r => documentName(r.document_type)], ['Rule', r => r.rule_name], ['Debit', r => r.debit], ['Credit', r => r.credit], ['Branch', r => r.branch], ['Status', r => r.state], ['', r => r.action]], rows) : h('p', { className: 'msg' }, 'No posting rules configured yet.'));
}
function erpTaxCodesPanel() {
  const codes = erpLedger.taxCodes || [], edit = window.erpTaxCodeEdit ? codes.find(x => x.id === window.erpTaxCodeEdit) : null;
  const accountOptions = [['', 'Not mapped'], ...(erpLedger.accounts || []).filter(x => x.active).sort((a, b) => a.code.localeCompare(b.code)).map(x => [x.id, `${x.code} · ${x.name}`])];
  const [cl, code] = field('Tax code'), [nl, name] = field('Name'), [rl, rate] = field('Rate %', 'number'), [tl, type] = coreSelect('Tax treatment', [['standard', 'Standard-rated'], ['zero_rated', 'Zero-rated'], ['exempt', 'Exempt']]), [il, inputAccount] = coreSelect('Input VAT account', accountOptions), [ol, outputAccount] = coreSelect('Output VAT account', accountOptions), [sl, state] = coreSelect('Status', [['true', 'Active'], ['false', 'Inactive']]);
  rate.min = '0'; rate.max = '100'; rate.step = '0.01';
  setValues([[code, edit?.code], [name, edit?.name], [rate, edit?.rate ?? 0], [type, edit?.tax_type || 'standard'], [inputAccount, edit?.input_account_id || ''], [outputAccount, edit?.output_account_id || ''], [state, String(edit?.active !== false)]]);
  const form = ledgerSaveForm([h('h3', {}, edit ? 'Edit tax code' : 'Add tax code'), h('p', { className: 'msg' }, 'Tax codes make VAT treatment explicit. Existing historical lines keep their stored rate; new posting workflows can use these mappings.'), h('div', { className: 'grid' }, cl, nl, rl, tl, il, ol, sl)], async () => {
    const c = code.value.trim().toUpperCase(), n = name.value.trim(), v = +rate.value;
    if (!c || !n || !Number.isFinite(v) || v < 0 || v > 100) throw new Error('Enter a code, name and VAT rate between 0 and 100.');
    if (type.value !== 'standard' && v !== 0) throw new Error('Zero-rated and exempt tax codes must have a 0% rate.');
    const payload = { code: c, name: n, rate: v, tax_type: type.value, input_account_id: inputAccount.value || null, output_account_id: outputAccount.value || null, active: state.value === 'true' };
    if (edit) ok(await sb.schema('acct').from('tax_codes').update(payload).eq('id', edit.id));
    else ok(await sb.schema('acct').from('tax_codes').insert({ ...payload, company_id: 1 }));
    window.erpTaxCodeEdit = null;
  });
  const accountName = id => { const a = (erpLedger.accounts || []).find(x => String(x.id) === String(id)); return a ? `${a.code} · ${a.name}` : 'Not mapped'; };
  const rows = codes.map(x => ({ ...x, input: accountName(x.input_account_id), output: accountName(x.output_account_id), state: h('span', { className: 'status-badge ' + (x.active ? 'good' : 'muted') }, x.active ? 'Active' : 'Inactive'), action: h('button', { type: 'button', onclick: () => { window.erpTaxCodeEdit = x.id; draw(); } }, 'Edit') }));
  return h('details', { className: 'card admin-panel', open: !!edit }, h('summary', {}, `Tax codes · ${codes.length} configured`), form,
    rows.length ? table([['Code', r => r.code], ['Treatment', r => r.tax_type], ['Rate', r => `${money(r.rate)}%`], ['Input account', r => r.input], ['Output account', r => r.output], ['Status', r => r.state], ['', r => r.action]], rows) : h('p', { className: 'msg' }, 'No tax codes are configured. Run the accounting tax migration or add the first code here.'));
}
function erpFixedAssetsPanel() {
  const assets = erpLedger.fixedAssets || [], edit = window.erpFixedAssetEdit ? assets.find(x => x.id === window.erpFixedAssetEdit) : null;
  const accounts = (erpLedger.accounts || []).filter(x => x.active).sort((a, b) => a.code.localeCompare(b.code));
  const accountOptions = [['', 'Choose account'], ...accounts.map(x => [x.id, `${x.code} · ${x.name}`])];
  const branchOptions = [['', 'Company-wide / unassigned'], ...erpCore.branches.filter(x => x.active).map(x => [x.id, x.name])];
  const [al, assetNo] = field('Asset number'), [nl, assetName] = field('Asset name'), [aal, assetAccount] = coreSelect('Asset cost account', accountOptions), [dal, accumulatedAccount] = coreSelect('Accumulated depreciation account', accountOptions), [eel, expenseAccount] = coreSelect('Depreciation expense account', accountOptions), [bl, branch] = coreSelect('Branch', branchOptions), [ql, acquiredOn] = field('Acquired on', 'date'), [il, inServiceOn] = field('In service on', 'date'), [cl, cost] = field('Cost (AED)', 'number'), [rl, residual] = field('Residual value (AED)', 'number'), [ll, life] = field('Useful life (months)', 'number'), [sl, status] = coreSelect('Status', [['draft', 'Draft'], ['active', 'Active'], ['disposed', 'Disposed']]), [notesLabel, notes] = field('Notes');
  cost.step = residual.step = '0.01'; life.step = '1'; life.min = '1';
  setValues([[assetNo, edit?.asset_no], [assetName, edit?.asset_name], [assetAccount, edit?.asset_account_id || ''], [accumulatedAccount, edit?.accumulated_account_id || ''], [expenseAccount, edit?.depreciation_expense_account_id || ''], [branch, edit?.branch_id || ''], [acquiredOn, edit?.acquired_on || today()], [inServiceOn, edit?.in_service_on || edit?.acquired_on || today()], [cost, edit?.cost ?? ''], [residual, edit?.residual_value ?? 0], [life, edit?.useful_life_months ?? 60], [status, edit?.status || 'draft'], [notes, edit?.notes || '']]);
  const form = ledgerSaveForm([h('h3', {}, edit ? 'Edit fixed asset' : 'Register fixed asset'), h('p', { className: 'msg' }, 'This register calculates a straight-line depreciation schedule for reporting. It does not post depreciation journals automatically.'), h('div', { className: 'grid' }, al, nl, aal, dal, eel, bl, ql, il, cl, rl, ll, sl, notesLabel)], async () => {
    const c = +cost.value, rv = +(residual.value || 0), months = +life.value;
    if (!assetNo.value.trim() || !assetName.value.trim()) throw new Error('Enter an asset number and name.');
    if (!assetAccount.value || !accumulatedAccount.value || !expenseAccount.value) throw new Error('Choose the cost, accumulated depreciation and expense accounts.');
    if (!Number.isFinite(c) || c <= 0) throw new Error('Cost must be greater than zero.');
    if (!Number.isFinite(rv) || rv < 0 || rv > c) throw new Error('Residual value must be between zero and cost.');
    if (!Number.isInteger(months) || months < 1) throw new Error('Useful life must be a whole number of months.');
    if (acquiredOn.value && inServiceOn.value && inServiceOn.value < acquiredOn.value) throw new Error('In-service date cannot be before the acquired date.');
    const payload = { asset_no: assetNo.value.trim().toUpperCase(), asset_name: assetName.value.trim(), asset_account_id: assetAccount.value, accumulated_account_id: accumulatedAccount.value, depreciation_expense_account_id: expenseAccount.value, branch_id: branch.value || null, acquired_on: acquiredOn.value || today(), in_service_on: inServiceOn.value || acquiredOn.value || today(), cost: c, residual_value: rv, useful_life_months: months, status: status.value, notes: notes.value.trim() };
    if (edit) ok(await sb.schema('acct').from('fixed_assets').update(payload).eq('id', edit.id));
    else ok(await sb.schema('acct').from('fixed_assets').insert({ ...payload, company_id: 1 }));
    window.erpFixedAssetEdit = null;
  });
  const accountName = id => { const a = accounts.find(x => String(x.id) === String(id)); return a ? `${a.code} · ${a.name}` : 'Not mapped'; };
  const rows = assets.map(x => ({ ...x, branch: branchName(x.branch_id), monthly: money(x.monthly_depreciation), accumulated: money(x.accumulated_depreciation), nbv: money(x.net_book_value), state: h('span', { className: 'status-badge ' + (x.status === 'active' ? 'good' : x.status === 'disposed' ? 'muted' : 'warn') }, x.status), action: h('button', { type: 'button', onclick: () => { window.erpFixedAssetEdit = x.id; draw(); } }, 'Edit') }));
  return h('details', { className: 'card admin-panel', open: !!edit }, h('summary', {}, `Fixed assets · ${assets.length} registered`), form,
    rows.length ? table([['Asset', r => `${r.asset_no} · ${r.asset_name}`], ['Branch', r => r.branch], ['Cost', r => money(r.cost), 1], ['Monthly depreciation', r => r.monthly, 1], ['Accumulated', r => r.accumulated, 1], ['Net book value', r => r.nbv, 1], ['Status', r => r.state], ['', r => r.action]], rows) : h('p', { className: 'msg' }, 'No fixed assets are registered. Apply app39.sql to enable the controlled register and schedule.'));
}
function erpAccountingSetupPanels() {
  return [h('div', { className: 'section-heading' }, h('div', {}, h('span', { className: 'eyebrow' }, 'ERP accounting control'), h('h3', {}, 'Chart of accounts and posting setup'), h('p', {}, 'Configure accounts, posting rules, tax treatment and fixed-asset schedules before enabling automated source posting.'))), erpAccountSetupPanel(), erpPostingRulesPanel(), erpTaxCodesPanel(), erpFixedAssetsPanel()];
}

function companyScreen() {
  const co = erpCore.company || {};
  const intro = h('section', { className: 'erp-hero' }, h('div', {}, h('span', { className: 'eyebrow' }, 'Company administration'), h('h2', {}, co.trade_name || setup.company?.name || 'WOFL ERP'), h('p', {}, 'One legal entity, multiple branches, and a single control plane for Finance Desk.')), h('div', { className: 'erp-hero-stat' }, h('b', {}, `${erpCore.branches.length}`), h('span', {}, 'branches')));
  if (!erpCore.loaded) return [intro, pettyAdminLink, coreNotice()];
  const [ll, legal] = field('Legal name'), [tl, trade] = field('Trading name'), [cl, currency] = field('Currency'), [zl, timezone] = field('Timezone'), [fl, fy] = field('Financial year starts', 'date');
  setValues([[legal, co.legal_name], [trade, co.trade_name], [currency, co.currency_code || 'AED'], [timezone, co.timezone || 'Asia/Dubai'], [fy, co.financial_year_start || `${new Date().getFullYear()}-01-01`]]);
  const companyForm = coreForm([h('h3', {}, 'Legal entity settings'), h('p', { className: 'msg' }, 'These values are shared by reports, documents and the future ledger.'), h('div', { className: 'grid' }, ll, tl, cl, zl, fl)], async () => {
    if (!legal.value.trim() || !trade.value.trim()) throw new Error('Enter both legal and trading names.');
    ok(await coreDb().from('company').update({ legal_name: legal.value.trim(), trade_name: trade.value.trim(), currency_code: currency.value.trim().toUpperCase(), timezone: timezone.value.trim(), financial_year_start: fy.value || null }).eq('id', 1));
  });
  const branchRows = erpCore.branches.map(b => ({ ...b, state: h('span', { className: 'status-badge ' + (b.active ? 'good' : 'muted') }, b.active ? 'Active' : 'Inactive'), action: h('button', { type: 'button', onclick: () => { const card = document.getElementById('branch-editor'); card.replaceChildren(branchEditor(b)); card.scrollIntoView({ behavior: 'smooth', block: 'center' }); } }, 'Edit') }));
  const branchTable = table([['Branch', r => r.name], ['Code', r => r.code], ['Status', r => r.state], ['Address', r => r.address?.label || '—'], ['', r => r.action]], branchRows);
  const departments = erpCore.departments.map(d => ({ ...d, action: h('button', { type: 'button', onclick: () => { const card = document.getElementById('department-editor'); card.replaceChildren(departmentEditor(d)); card.scrollIntoView({ behavior: 'smooth', block: 'center' }); } }, 'Edit') }));
  const branchHeading = h('div', { className: 'section-heading' }, h('div', {}, h('span', { className: 'eyebrow' }, 'Organisation'), h('h3', {}, 'Branches'), h('p', {}, 'Branch is optional on transactions; use it when operational ownership matters.')));
  const departmentHeading = h('div', { className: 'section-heading' }, h('div', {}, h('span', { className: 'eyebrow' }, 'People structure'), h('h3', {}, 'Departments'), h('p', {}, 'Keep department master data ready for approvals and reporting.')));
  return [intro, companyForm, h('div', { className: 'admin-grid' }, h('section', {}, branchHeading, branchTable, h('div', { id: 'branch-editor' }, branchEditor()), departmentHeading, table([['Code', r => r.code], ['Department', r => r.name], ['', r => r.action]], departments), h('div', { id: 'department-editor' }, departmentEditor())))];
}

function approvalRuleEditor(row) {
  const types = ['bill', 'payment', 'purchase_request', 'purchase_order', 'journal', 'payroll', 'petty_topup', 'petty_claim'];
  const [dl, type] = coreSelect('Document type', types.map(x => [x, documentName(x)]));
  const [bl, branch] = coreSelect('Branch scope', [['', 'All branches'], ...erpCore.branches.map(x => [x.id, x.name])]);
  const [rl, role] = coreSelect('Approver role', erpCore.roles.filter(x => x.active).map(x => [x.code, x.name]));
  const [minl, min] = field('Minimum amount', 'number'), [maxl, max] = field('Maximum amount (blank = no limit)', 'number'), [sl, sequence] = field('Approval step', 'number');
  setValues([[type, row?.document_type || 'bill'], [branch, row?.branch_id || ''], [role, row?.approver_role || erpCore.roles[0]?.code], [min, row?.min_amount ?? 0], [max, row?.max_amount ?? ''], [sequence, row?.sequence_no || 1]]);
  return coreForm([h('h3', {}, row ? 'Edit approval rule' : 'Add approval rule'), h('p', {}, 'Rules are configuration only in this phase. The posting engine will consume them before a document is approved.'), h('div', { className: 'grid' }, dl, bl, rl, minl, maxl, sl)], async () => {
    const lo = +min.value || 0, hi = max.value === '' ? null : +max.value;
    if (hi != null && hi < lo) throw new Error('Maximum amount must be greater than or equal to minimum amount.');
    const payload = { document_type: type.value, branch_id: branch.value || null, approver_role: role.value, min_amount: lo, max_amount: hi, sequence_no: Math.max(1, +sequence.value || 1), active: true };
    if (row) ok(await sb.schema('core').from('approval_rules').update(payload).eq('id', row.id));
    else ok(await sb.schema('core').from('approval_rules').insert(payload));
    coreRuleEdit = null;
  });
}

function approvalInbox() {
  const types = ['bill', 'payment', 'purchase_request', 'purchase_order', 'journal', 'payroll', 'petty_topup', 'petty_claim'];
  const [tl, type] = coreSelect('Document type', types.map(x => [x, documentName(x)]));
  const [il, doc] = field('Document ID / reference'), [al, amount] = field('Amount (AED)', 'number');
  const [bl, branch] = coreSelect('Branch scope', [['', 'Company-wide'], ...erpCore.branches.filter(x => x.active).map(x => [x.id, x.name])]);
  const msg = h('span', { className: 'msg', role: 'status' });
  const submit = h('form', { className: 'card' }, h('h3', {}, 'Submit for approval'), h('p', {}, 'Use this when a source module is not yet connected to the approval engine. The document ID remains the traceable link.'), h('div', { className: 'grid' }, tl, il, al, bl), h('div', { className: 'bar' }, h('button', { className: 'main' }, 'Submit request'), msg));
  submit.onsubmit = async e => { e.preventDefault(); msg.textContent = 'Submitting…'; submit.querySelector('button').disabled = true; try { ok(await sb.schema('core').rpc('submit_approval', { p_document_type: type.value, p_document_id: doc.value.trim(), p_amount: +amount.value || 0, p_branch_id: branch.value || null, p_step_no: 1 })); msg.textContent = 'Approval request submitted.'; await loadCore(); draw(); } catch (err) { msg.textContent = err.message || String(err); submit.querySelector('button').disabled = false; } };
  const rows = (erpCore.approvalRequests || []).map(r => ({ ...r, branchName: branchName(r.branch_id), maker: r.requested_by === me ? 'You' : r.requested_by, state: h('span', { className: 'status-badge ' + (r.status === 'approved' ? 'good' : r.status === 'rejected' ? 'muted' : r.status === 'cancelled' ? 'muted' : 'warn') }, r.status), action: r.status === 'pending' && r.requested_by !== me ? h('div', { className: 'row-actions' }, h('button', { type: 'button', onclick: async () => { const note = prompt('Approval note (optional):') || ''; try { ok(await sb.schema('core').rpc('decide_approval', { p_request_id: r.id, p_decision: 'approved', p_note: note })); await loadCore(); draw(); } catch (err) { alert(err.message || String(err)); } } }, 'Approve'), h('button', { type: 'button', onclick: async () => { const note = prompt('Reason for rejection:'); if (!note?.trim()) return; try { ok(await sb.schema('core').rpc('decide_approval', { p_request_id: r.id, p_decision: 'rejected', p_note: note.trim() })); await loadCore(); draw(); } catch (err) { alert(err.message || String(err)); } } }, 'Reject')) : r.status === 'pending' && r.requested_by === me ? h('button', { type: 'button', onclick: async () => { if (!confirm('Cancel this pending request?')) return; try { ok(await sb.schema('core').rpc('cancel_approval', { p_request_id: r.id, p_note: 'Cancelled by maker' })); await loadCore(); draw(); } catch (err) { alert(err.message || String(err)); } } }, 'Cancel') : '' }));
  return [h('div', { className: 'section-heading' }, h('div', {}, h('span', { className: 'eyebrow' }, 'Approval inbox'), h('h3', {}, 'Requests and decisions'), h('p', {}, 'The maker cannot approve their own request. Every decision is written to the central audit log.'))), submit, rows.length ? table([['Document', r => documentName(r.document_type)], ['Reference', r => r.document_id], ['Amount', r => money(r.amount), 1], ['Branch', r => r.branchName], ['Maker', r => r.maker], ['Status', r => r.state], ['Submitted', r => r.submitted_at ? new Date(r.submitted_at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }) : '—'], ['', r => r.action]], rows) : h('p', { className: 'msg' }, 'No approval requests yet.')];
}

function erpBackupSnapshot() {
  return {
    format: 'wofl-erp-backup',
    version: 1,
    exported_at: new Date().toISOString(),
    source: 'WOFL ERP Finance Desk',
    note: 'Snapshot of records loaded by the authenticated Finance Desk session. Supabase Storage attachments are not embedded; keep the private storage backup alongside this file.',
    cash_desk: { setup, sales, bank, suppliers, bills, cheques, statements, pos, plan, owed, credits },
    petty_cash: { transactions: pettyCashRows, profiles: pettyProfiles, vendors: pettyAll, items: pItems, uoms, payslips: wageData?.slips || [], pay_lines: wageData?.lines || [] },
    erp: { core: erpCore, ledger: erpLedger, journal: erpJournal, settlements: finAlloc, procurement: erpProcurement },
    audit: changes
  };
}

function administrationBackupPanel() {
  const datasets = [
    ['Cash Desk', [setup, sales, bank, suppliers, bills, cheques, statements, pos, plan, owed, credits]],
    ['Petty Cash', [pettyCashRows, pettyProfiles, pettyAll, pItems, uoms, wageData?.slips, wageData?.lines]],
    ['ERP control', [erpCore.company, erpCore.branches, erpCore.departments, erpCore.roles, erpCore.permissions, erpCore.rolePermissions, erpCore.userRoles, erpCore.userBranches, erpCore.approvalRules, erpCore.approvalRequests, erpCore.attachments]],
    ['Accounting', [erpLedger.accounts, erpLedger.periods, erpLedger.postingRules, erpJournal.entries, erpJournal.lines, erpJournal.trial]],
    ['Procurement', [erpProcurement.requests, erpProcurement.lines, erpProcurement.prices, erpProcurement.orders, erpProcurement.orderLines, erpProcurement.receipts, erpProcurement.receiptLines, erpProcurement.matches, erpProcurement.bills, erpProcurement.billLines, erpProcurement.billMatches, erpProcurement.payments, erpProcurement.paymentStatus]],
    ['Settlements & audit', [finAlloc.rows, changes?.waiting, changes?.latest]]
  ];
  const count = datasets.reduce((n, [, lists]) => n + lists.reduce((m, rows) => m + (Array.isArray(rows) ? rows.length : rows ? 1 : 0), 0), 0);
  const status = h('span', { className: 'msg', role: 'status' });
  const download = h('button', { type: 'button', className: 'main', onclick: () => {
    const stamp = new Date().toISOString().replace(/[T:]/g, '-').replace(/\.\d{3}Z$/, 'Z');
    downloadJson(`WOFL-ERP-backup-${stamp}.json`, erpBackupSnapshot());
    status.textContent = `Backup downloaded at ${new Date().toLocaleTimeString()}. Keep it with your scheduled Supabase backup.`;
  } }, 'Download full ERP snapshot');
  return h('details', { className: 'card admin-panel backup-panel' },
    h('summary', {}, `Backup & export · ${count.toLocaleString()} loaded record(s)`),
    h('p', {}, 'Create a portable, timestamped JSON copy before migrations, period close or bulk imports. The snapshot includes the data visible to this authenticated session across both databases and never includes session tokens.'),
    h('div', { className: 'backup-scope' }, datasets.map(([name, lists]) => {
      const rows = lists.reduce((n, value) => n + (Array.isArray(value) ? value.length : value ? 1 : 0), 0);
      return h('span', { className: 'status-badge ' + (rows ? 'good' : 'muted') }, `${name} · ${rows}`);
    })),
    h('div', { className: 'bar' }, download, status),
    h('p', { className: 'msg' }, 'Attachments stored in Supabase Storage are intentionally referenced, not embedded. Export those from the Documents screen or retain the provider backup for a complete restore test.')
  );
}

function administrationMonitoringPanel() {
  const errors = erpCore.clientErrors || [];
  const unresolved = errors.filter(x => !x.resolved_at).length;
  const rows = errors.map(x => ({
    ...x,
    occurred: x.occurred_at ? new Date(x.occurred_at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }) : '—',
    state: h('span', { className: 'status-badge ' + (x.resolved_at ? 'good' : 'warn') }, x.resolved_at ? 'Resolved' : 'Open'),
    action: x.resolved_at ? '' : h('button', { type: 'button', onclick: async () => {
      try { ok(await coreDb().from('client_error_events').update({ resolved_at: new Date().toISOString(), resolved_by: me || null }).eq('id', x.id)); await loadCore(); draw(); }
      catch (e) { alert(e.message || String(e)); }
    } }, 'Resolve')
  }));
  const refresh = h('button', { type: 'button', onclick: async () => { refresh.disabled = true; try { await loadCore(); draw(); } finally { refresh.disabled = false; } } }, 'Refresh errors');
  return h('details', { className: 'card admin-panel', open: unresolved > 0 },
    h('summary', {}, `Operations & error journal · ${unresolved} unresolved`),
    h('p', {}, 'The Finance Desk records unexpected browser errors with route and technical context only. Receipts, passwords, tokens and request payloads are never sent. Use this list to spot recurring issues and close each one after investigation.'),
    h('div', { className: 'bar' }, refresh, h('span', { className: 'msg' }, `${errors.length} recent event(s) loaded`)),
    rows.length ? table([['When', r => r.occurred], ['Route', r => r.route || '—'], ['Message', r => r.message], ['Status', r => r.state], ['', r => r.action]], rows) : h('p', { className: 'msg' }, 'No client errors have been recorded.'));
}

function administrationMigrationPanel() {
  if (!erpMigration.loaded) return h('details', { className: 'card admin-panel' }, h('summary', {}, 'Legacy migration · not enabled'), h('p', { className: 'msg' }, 'Run the Finance Desk ERP migration SQL before starting the controlled legacy-to-ledger migration.'));
  const summary = erpMigration.summary || [];
  const pending = summary.reduce((n, r) => n + (+r.pending || 0), 0);
  const exceptions = summary.reduce((n, r) => n + (+r.exceptions || 0), 0);
  const runStatus = h('span', { className: 'msg', role: 'status' });
  const migrate = h('button', { type: 'button', className: 'main', disabled: !pending, onclick: async () => {
    if (!confirm(`Migrate up to 500 legacy rows into the ERP ledger? Existing rows are never deleted and already migrated rows are skipped.`)) return;
    migrate.disabled = true; runStatus.textContent = 'Migrating…';
    try {
      const run = ok(await sb.schema('fin').rpc('migrate_legacy_batch', { p_limit: 500 }));
      runStatus.textContent = `Completed: ${run.migrated_count || 0} migrated, ${run.skipped_count || 0} summaries retained, ${run.exception_count || 0} exception(s).`;
      await loadCore(); draw();
    } catch (e) { runStatus.textContent = e.message || String(e); migrate.disabled = false; }
  } }, pending ? 'Migrate next 500 rows' : 'Legacy rows reconciled');
  const last = erpMigration.lastRun;
  const runNote = last ? `Last run ${last.finished_at ? new Date(last.finished_at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }) : 'in progress'} · ${last.migrated_count || 0} migrated · ${last.exception_count || 0} exceptions` : 'No migration run has been started.';
  const rows = summary.map(r => ({ ...r, state: h('span', { className: 'status-badge ' + (+r.exceptions ? 'warn' : +r.pending ? 'muted' : 'good') }, +r.exceptions ? `${r.exceptions} exception(s)` : +r.pending ? `${r.pending} pending` : 'Complete') }));
  const exceptionRows = (erpMigration.exceptions || []).map(r => ({ ...r, source: `${r.source_table} #${r.source_id}`, when: r.updated_at ? new Date(r.updated_at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }) : '—' }));
  return h('details', { className: 'card admin-panel', open: pending > 0 || exceptions > 0 },
    h('summary', {}, `Legacy migration & reconciliation · ${pending ? `${pending} pending` : 'complete'}${exceptions ? ` · ${exceptions} exceptions` : ''}`),
    h('p', {}, 'This control plane posts legacy Cash Desk evidence into the ERP double-entry ledger exactly once. Original cd_* rows remain intact, every migrated row keeps a source reference and hash, and summary-only aggregator statements are explicitly retained as skipped to prevent double counting.'),
    h('div', { className: 'bar' }, migrate, runStatus), h('p', { className: 'msg' }, runNote),
    rows.length ? table([['Source', r => r.source_table], ['Rows', r => r.total, 1], ['Migrated', r => r.migrated, 1], ['Pending', r => r.pending, 1], ['Amount', r => money(r.source_amount), 1], ['State', r => r.state]], rows) : h('p', { className: 'msg' }, 'No legacy rows were found.'),
    exceptionRows.length ? [h('h3', {}, 'Exceptions requiring review'), table([['Source', r => r.source], ['Amount', r => money(r.source_amount), 1], ['Error', r => r.error], ['Updated', r => r.when]], exceptionRows)] : ''
  );
}

function administrationScreen() {
  const pettyAdminUrl = new URL('../admin.html', window.location.href).href;
  const intro = h('section', { className: 'erp-hero' }, h('div', {}, h('span', { className: 'eyebrow' }, 'Administration'), h('h2', {}, 'Roles, access and approvals'), h('p', {}, 'Control who can work in each area without turning the free-tier project into a second transaction database.')), h('div', { className: 'erp-hero-stat' }, h('b', {}, `${erpCore.userRoles.length}`), h('span', {}, 'assigned users')));
  const pettyAdminLink = h('div', { className: 'card admin-panel admin-app-link' },
    h('div', {}, h('span', { className: 'eyebrow' }, 'PETTY CASH APP'), h('h3', {}, 'Open Petty Cash administration'), h('p', {}, 'Manage staff profiles, payroll setup, categories, items, users and the Petty Cash operating controls from the dedicated Admin page.')),
    h('a', { className: 'main', href: pettyAdminUrl }, 'Open Petty Cash Admin'));
  if (!erpCore.loaded) return [intro, coreNotice()];
  const [ul, user] = field('User UUID'), [rl, role] = coreSelect('Role', erpCore.roles.filter(x => x.active).map(x => [x.code, x.name]));
  const [al, activeState] = coreSelect('Access', [['true', 'Active'], ['false', 'Inactive']]);
  const roleForm = coreForm([h('h3', {}, 'Assign a role'), h('p', {}, 'Paste the authenticated Supabase user UUID. Email lookup stays server-side and is not copied into the browser.'), h('div', { className: 'grid' }, ul, rl, al)], async () => {
    if (!/^[0-9a-f-]{36}$/i.test(user.value.trim())) throw new Error('Enter a valid user UUID.');
    ok(await coreDb().from('user_roles').upsert({ user_id: user.value.trim(), role_code: role.value, active: activeState.value === 'true', assigned_by: me || null }, { onConflict: 'user_id' }));
  });
  const userRows = erpCore.userRoles.map(u => ({ ...u, role: roleName(u.role_code), state: h('span', { className: 'status-badge ' + (u.active ? 'good' : 'muted') }, u.active ? 'Active' : 'Inactive') }));
  const [bul, branchUser] = field('User UUID'), [bll, branch] = coreSelect('Branch', erpCore.branches.filter(x => x.active).map(x => [x.id, x.name]));
  const branchAssignmentForm = coreForm([h('h3', {}, 'Assign a branch'), h('p', {}, 'Branch access is optional. Add one row for each branch a user may operate; company-wide transactions remain available where the role permits.'), h('div', { className: 'grid' }, bul, bll)], async () => {
    if (!/^[0-9a-f-]{36}$/i.test(branchUser.value.trim())) throw new Error('Enter a valid user UUID.');
    if (!branch.value) throw new Error('Choose a branch.');
    ok(await coreDb().from('user_branches').upsert({ user_id: branchUser.value.trim(), branch_id: branch.value }, { onConflict: 'user_id,branch_id' }));
  });
  const branchRows = (erpCore.userBranches || []).map(x => ({ ...x, branch: branchName(x.branch_id), action: h('button', { type: 'button', onclick: async () => { if (!confirm('Remove this branch assignment?')) return; try { ok(await coreDb().from('user_branches').delete().eq('user_id', x.user_id).eq('branch_id', x.branch_id)); await loadCore(); draw(); } catch (e) { alert(e.message || String(e)); } } }, 'Remove') }));
  const [prl, permissionRole] = coreSelect('Role to change', erpCore.roles.filter(x => x.active).map(x => [x.code, x.name])), [ppl, permission] = coreSelect('Permission', erpCore.permissions.map(x => [x.code, `${x.code} · ${x.description}`])), [pal, permissionAction] = coreSelect('Change', [['grant', 'Grant permission'], ['revoke', 'Revoke permission']]);
  const permissionPreview = h('p', { className: 'erp-impact' });
  const refreshPermissionPreview = () => { const r = erpCore.roles.find(x => x.code === permissionRole.value), p = erpCore.permissions.find(x => x.code === permission.value), has = erpCore.rolePermissions.some(x => x.role_code === permissionRole.value && x.permission_code === permission.value); permissionPreview.textContent = r && p ? `${r.name} · ${p.code} is currently ${has || r.code === 'owner' ? 'granted' : 'not granted'}. ${permissionAction.value === 'grant' ? 'Granting affects every active user with this role.' : 'Revoking affects every active user with this role.'}` : 'Choose a role and permission to preview the access change.'; };
  [permissionRole, permission, permissionAction].forEach(x => { x.onchange = refreshPermissionPreview; }); refreshPermissionPreview();
  const permissionForm = coreForm([h('h3', {}, 'Edit role permissions'), h('p', {}, 'Use this only for deliberate access changes. The Owner role always retains full access and cannot have permissions revoked.'), h('div', { className: 'grid' }, prl, ppl, pal), permissionPreview], async () => {
    if (!permissionRole.value || !permission.value) throw new Error('Choose both a role and a permission.');
    if (permissionRole.value === 'owner' && permissionAction.value === 'revoke') throw new Error('Owner permissions cannot be revoked.');
    const query = coreDb().from('role_permissions').delete().eq('role_code', permissionRole.value).eq('permission_code', permission.value);
    if (permissionAction.value === 'grant') ok(await coreDb().from('role_permissions').upsert({ role_code: permissionRole.value, permission_code: permission.value }, { onConflict: 'role_code,permission_code' }));
    else ok(await query);
  });
  const rolePermissionRows = erpCore.roles.map(r => ({ role: r.name, permissions: erpCore.rolePermissions.filter(x => x.role_code === r.code).map(x => x.permission_code).join(' · ') || 'No permissions configured' }));
  const rules = erpCore.approvalRules.map(r => ({ ...r, scope: branchName(r.branch_id), role: roleName(r.approver_role), range: `${money(r.min_amount)} – ${r.max_amount == null ? 'No limit' : money(r.max_amount)}`, state: h('span', { className: 'status-badge ' + (r.active ? 'good' : 'muted') }, r.active ? 'Active' : 'Inactive'), action: h('div', { className: 'row-actions' }, h('button', { type: 'button', onclick: () => { coreRuleEdit = r.id; draw(); } }, 'Edit'), r.active ? h('button', { type: 'button', onclick: async () => { if (!confirm('Deactivate this approval rule?')) return; ok(await sb.schema('core').from('approval_rules').update({ active: false }).eq('id', r.id)); await loadCore(); draw(); } }, 'Deactivate') : '') }));
  const pending = erpCore.approvalRequests.filter(r => r.status === 'pending').length;
  const accessPanel = h('details', { className: 'card admin-panel', open: true }, h('summary', {}, `Access control · ${userRows.length} role assignment(s)`), roleForm,
    h('div', { className: 'section-heading' }, h('div', {}, h('span', { className: 'eyebrow' }, 'Assignments'), h('h3', {}, 'Current role assignments'), h('p', {}, 'Assign one primary role per user. Existing Finance Desk super admins remain fully enabled.'))),
    userRows.length ? table([['User UUID', r => r.user_id], ['Role', r => r.role], ['Status', r => r.state], ['Assigned', r => r.created_at ? nice(r.created_at.slice(0, 10)) : '—']], userRows) : h('p', { className: 'msg' }, 'No role assignments yet.'),
    branchAssignmentForm,
    h('div', { className: 'section-heading' }, h('div', {}, h('span', { className: 'eyebrow' }, 'Branch scope'), h('h3', {}, 'User branch assignments'), h('p', {}, 'Use this to attribute operational work and approvals without forcing a branch on every transaction.'))),
    branchRows.length ? table([['User UUID', r => r.user_id], ['Branch', r => r.branch], ['', r => r.action]], branchRows) : h('p', { className: 'msg' }, 'No branch assignments yet.'),
    permissionForm,
    h('div', { className: 'section-heading' }, h('div', {}, h('span', { className: 'eyebrow' }, 'Permissions'), h('h3', {}, 'Role permission matrix'), h('p', {}, 'Read-only summary of the permissions enforced by the database.'))),
    table([['Role', r => r.role], ['Granted permissions', r => r.permissions]], rolePermissionRows));
  const rulesPanel = h('details', { className: 'card admin-panel', open: !!coreRuleEdit }, h('summary', {}, `Approval rules · ${rules.length} configured`),
    coreRuleEdit ? approvalRuleEditor(erpCore.approvalRules.find(r => r.id === coreRuleEdit)) : approvalRuleEditor(),
    h('div', { className: 'section-heading' }, h('div', {}, h('span', { className: 'eyebrow' }, 'Approval matrix'), h('h3', {}, 'Configured approval rules'), h('p', {}, 'Use amount bands and approver roles; source modules submit requests through the shared inbox.'))),
    rules.length ? table([['Document', r => documentName(r.document_type)], ['Scope', r => r.scope], ['Amount band', r => r.range], ['Approver', r => r.role], ['Step', r => r.sequence_no], ['Status', r => r.state], ['', r => r.action]], rules) : h('p', { className: 'msg' }, 'No approval rules configured yet.'));
  const inboxPanel = h('details', { className: 'card admin-panel', open: pending > 0 }, h('summary', {}, `Approval inbox · ${pending} pending request(s)`), ...approvalInbox());
  return [intro, pettyAdminLink, h('div', { className: 'grid kpi-grid' }, h('div', { className: 'card' }, h('span', { className: 'eyebrow' }, 'ASSIGNMENTS'), h('div', { className: 'big' }, `${userRows.length}`), h('p', {}, 'Users with a primary role')), h('div', { className: 'card' }, h('span', { className: 'eyebrow' }, 'PERMISSIONS'), h('div', { className: 'big' }, `${erpCore.permissions.length}`), h('p', {}, 'Database-enforced actions')), h('div', { className: 'card' }, h('span', { className: 'eyebrow' }, 'APPROVALS'), h('div', { className: 'big' }, `${pending}`), h('p', {}, 'Pending decisions'))), h('div', { className: 'admin-stack' }, accessPanel, rulesPanel, inboxPanel, administrationMigrationPanel(), administrationBackupPanel(), administrationMonitoringPanel())];
}

const NAV_GROUPS = [
  ['Workspace', ['Home']],
  ['Finance Desk', ['Sales', 'Deposit', 'Bank', 'Cheques', 'Settlements', 'Petty Cash']],
  ['Planning', ['Monthly', 'Plan']],
  ['Procurement', ['Procurement']],
  ['Accounting', ['Accounts', 'Journal', 'Payroll']],
  ['Company', ['Company']],
  ['Control', ['Reports', 'Changes', 'Sign documents', 'Administration']]
];
const NAV_META = {
  Home: ['Home', 'A clear view of today’s operating position'],
  Sales: ['Sales', 'Review daily sales and trading performance'],
  Deposit: ['Deposits', 'Match branch cash to bank deposits'],
  Bank: ['Banking', 'Capture and review bank movements'],
  Cheques: ['Cheques', 'Track issued, pending and cleared cheques'],
  Aggregators: ['Settlements', 'Reconcile aggregator statements'],
  Settlements: ['Settlements', 'Reconcile aggregator statements'],
  'Petty Cash': ['Petty Cash', 'Top-ups, cash counts and holder balances'],
  Monthly: ['Cash calendar', 'Plan payments and monitor live cash'],
  Plan: ['Planning', 'Budget, forecast and scenario controls'],
  Vendors: ['Vendors & bills', 'Vendors, bills and payable controls'],
  Procurement: ['Procurement & payables', 'Direct purchase orders, receiving, bills, payments and vendors'],
  Accounts: ['Accounting', 'Statements, chart of accounts and controls'],
  Journal: ['Journal', 'Balanced entries, posting and trial balance'],
  Payroll: ['People & payroll', 'Payroll runs, wages and employee costs'],
  Company: ['Company', 'Legal entity, branches and departments'],
  Reports: ['Reports', 'One reporting centre for the business'],
  Changes: ['Audit trail', 'Review changes and approvals'],
  'Sign documents': ['Documents', 'Sign and track business documents'],
  Administration: ['Administration', 'Roles, permissions and approval rules']
};
const navIcon = name => ({ Home: '⌂', Sales: '↗', Deposit: '⇩', Bank: '▣', Cheques: '✓', Aggregators: '◌', Settlements: '◌', 'Petty Cash': '◉', Monthly: '▤', Plan: '◫', Vendors: '◇', Procurement: '◇', Accounts: '◎', Journal: '≡', Payroll: '♙', Company: '⌘', Reports: '▥', Changes: '◒', 'Sign documents': '✎', Administration: '⚙' }[name] || '•');
const NAV_GROUP_DEFAULTS = { Workspace: 'Home', 'Finance Desk': 'Sales', Planning: 'Monthly', Procurement: 'Procurement', Accounting: 'Accounts', Company: 'Company', Control: 'Reports' };
function draw(row) {
  if (row instanceof Event) row = undefined;
  cache = null;
  scheduleTabData(tab);
  const kept = [...main.querySelectorAll('.scroll')].map(e => e.scrollTop);
  const available = n => Object.prototype.hasOwnProperty.call(screens, n)
    && (bills || !['Cheques', 'Vendors'].includes(n))
    && ((bills && budget && plan) || n !== 'Monthly')
    && ((bills && budget) || n !== 'Plan')
    && (changes || n !== 'Changes');
  const nav = h('nav', { 'aria-label': 'Main navigation' },
    h('div', { className: 'nav-brand' }, h('img', { src: '../assets/wofl-logo.png', alt: 'WOFL' }), h('div', {}, h('strong', {}, 'WOFL'), h('small', {}, 'ERP · Finance Desk'))),
    h('a', { className: 'nav-admin', href: new URL('../admin.html', window.location.href).href }, '⚙  Petty Cash Admin'),
    ...NAV_GROUPS.flatMap(([group, names]) => {
      const items = names.filter(available);
      if (!items.length) return [];
      const destination = NAV_GROUP_DEFAULTS[group] && available(NAV_GROUP_DEFAULTS[group]) ? NAV_GROUP_DEFAULTS[group] : items[0];
      const openScreen = n => {
        tab = n; moved = null; openVendor = ''; mode = ''; itemEdit = null; if (phone()) document.body.classList.remove('side');
        draw();
      };
      return [h('button', { className: 'nav-section nav-section-link', type: 'button', 'data-screen': destination, onclick: () => openScreen(destination) }, group), ...items.map(n => h('button', { className: n === tab ? 'on' : '', 'data-screen': n, onclick: () => openScreen(n) }, h('span', { className: 'nav-icon', 'aria-hidden': 'true' }, navIcon(n)), h('span', {}, NAV_META[n]?.[0] || n)))];
    }),
    h('div', { className: 'nav-footer' }, h('span', { className: 'status-dot' }), 'Connected to WOFL Cloud'));
  document.body.dataset.title = tab;
  const [title, subtitle] = NAV_META[tab] || [tab, ''];
  const search = h('input', { className: 'page-search', type: 'search', placeholder: 'Search this workspace…', ariaLabel: 'Search this workspace' });
  search.oninput = () => {
    const query = search.value.trim().toLowerCase();
    main.querySelectorAll('.stack tbody tr, .report tbody tr').forEach(tr => { tr.hidden = !!query && !tr.textContent.toLowerCase().includes(query); });
  };
  const appearance = h('button', { type: 'button', className: 'appearance-toggle', title: 'Toggle light and dark appearance', ariaLabel: 'Toggle light and dark appearance', onclick: toggleAppearance }, document.documentElement.dataset.theme === 'dark' ? '☀' : '◐');
  const density = h('button', { type: 'button', className: 'density-toggle', title: 'Toggle comfortable and compact data view', ariaLabel: 'Toggle comfortable and compact data view', onclick: toggleDensity }, document.body.classList.contains('compact') ? '↕' : '☷');
  const top = h('header', { className: 'topbar' }, menu,
    h('div', { className: 'topbar-heading' }, h('span', { className: 'eyebrow' }, 'WOFL ERP  /  ' + (NAV_GROUPS.find(g => g[1].includes(tab))?.[0] || 'Workspace')), h('h1', {}, title), h('p', {}, subtitle)),
    h('div', { className: 'topbar-actions' }, search, density, appearance, h('span', { className: 'online-pill' }, h('span', { className: 'status-dot' }), 'Online')));
  let body;
  try {
    body = screens[tab] ? screens[tab](row) : [h('div', { className: 'card erp-notice' }, h('b', {}, 'This workspace is not available'), h('p', {}, `The ${tab} module is not registered yet.`))];
  } catch (error) {
    const message = error?.message || String(error);
    reportClientError(error, { source: 'screen-render', screen: tab });
    body = [h('div', { className: 'card erp-notice' }, h('b', {}, `Could not open ${title}`), h('p', {}, message), h('button', { type: 'button', onclick: () => open().catch(fail) }, 'Reload workspace'))];
    console.error(`WOFL ERP failed to render ${tab}`, error);
  }
  if (erpAttachmentTarget && ['Bank', 'Cheques'].includes(tab)) body = [...(Array.isArray(body) ? body : [body]), erpAttachmentWorkspace()];
  const workspaceClass = `workspace-${String(tab).toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
  const content = h('div', { className: `page-content ${workspaceClass}` }, ...(Array.isArray(body) ? body : [body]));
  const renderShell = () => {
    main.replaceChildren(nav, top, content);
    enhanceEmptyStates(content);
    if (row && tab !== 'Monthly') scrollTo(0, 0);
    if (tab === 'Monthly') main.querySelectorAll('.scroll').forEach((e, i) => { e.scrollTop = kept[i] || 0; });
  };
  document.querySelector('.route-progress')?.remove();
  document.body.append(h('div', { className: 'route-progress', 'aria-hidden': 'true' }));
  if (document.startViewTransition && !reducedMotion()) {
    try { document.startViewTransition(renderShell); } catch (_) { renderShell(); }
  } else renderShell();
}

async function open() {
  const { session } = ok(await sb.auth.getSession());
  if (!session) return signIn('');
  if (!ok(await sb.from('cashdesk_admins').select('user_id')).length) { await sb.auth.signOut(); return signIn('This account has no Cash Desk access.'); }
  main.replaceChildren(skeletonShell());
  moduleLoads.clear(); moduleLoading.clear();
  await reload();
  draw();
}
function fail(e) {
  reportClientError(e, { source: 'workspace-open' });
  main.replaceChildren(h('p', { className: 'msg' }, 'Could not open: ' + e.message));
}
function signIn(text) {
  const [el, email] = field('Email', 'email'), [pl, pass] = field('Password', 'password'), msg = h('p', { className: 'msg' }, text);
  const f = h('form', { className: 'auth-card' }, h('div', { className: 'auth-mark' }, h('img', { src: '../assets/wofl-logo.png', alt: 'WOFL' })), h('span', { className: 'eyebrow' }, 'WOFL ERP · FINANCE DESK'), h('h1', {}, 'Welcome back'), h('p', { className: 'auth-copy' }, 'Sign in to review cash, sales, settlements and accounting in one place.'), h('div', { className: 'grid' }, el, pl), h('div', { className: 'bar' }, h('button', { className: 'main' }, 'Sign in')), msg);
  f.onsubmit = async e => {
    e.preventDefault();
    const { error } = await sb.auth.signInWithPassword({ email: email.value.trim(), password: pass.value });
    if (error) msg.textContent = error.message; else open().catch(fail);
  };
  main.replaceChildren(h('div', { className: 'auth-screen' }, f));
}
open().catch(fail);
})();
