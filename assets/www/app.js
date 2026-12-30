/* ==========================================================================
   WOFL Petty Cash Tracking — app logic
   Architecture: transactions in IndexedDB are the single source of truth.
   Balances, category totals, and employee totals are always computed from
   that ledger, never stored separately — so nothing can drift out of sync.
   ========================================================================== */

'use strict';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const DB_NAME = 'WOFLPettyCashDB';
const DB_VERSION = 4;
const MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024;

// Kept inline specifically so exports also work when index.html is opened
// directly from a device (file://). Browsers block html2canvas and fetch from
// reading a separate image file in that mode, which previously caused every
// export option to fail.
const WOFL_LOGO_DATA_URL = 'data:image/jpeg;base64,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';

// Exports use the supplied PNG, not the legacy compressed JPEG above. This
// preserves the clean WOFL lettering in Excel, PDF, and JPEG reports.
let exportLogoDataUrlPromise = null;
async function getExportLogoDataUrl() {
  if (!exportLogoDataUrlPromise) {
    exportLogoDataUrlPromise = (async () => {
      if (window.WOFL_EXPORT_LOGO_DATA_URL) return window.WOFL_EXPORT_LOGO_DATA_URL;
      try {
        const image = await loadCanvasImage('./assets/wofl-logo.png');
        const canvas = document.createElement('canvas');
        canvas.width = image.naturalWidth || image.width;
        canvas.height = image.naturalHeight || image.height;
        canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
        return canvas.toDataURL('image/png');
      } catch (_) {
        return WOFL_LOGO_DATA_URL;
      }
    })();
  }
  return exportLogoDataUrlPromise;
}

const DEFAULT_CATEGORIES = [
  { name: 'Kitchen Petty Purchases', subcategories: [
    'Ingredients & Perishables',
    'Kitchen Utensils & Small Equipment',
    'Cleaning & Hygiene Supplies',
    'Packaging & Disposables',
    'Gas Cylinder Refill',
    'Other Kitchen Purchase'
  ] },
  { name: 'General Expenses', subcategories: [
    'Repair & Maintenance',
    'Office & Stationery Supplies',
    'Courier & Postage',
    'Staff Welfare & Refreshments',
    'Utility Top-ups',
    'Miscellaneous'
  ] },
  { name: 'PRO', subcategories: [
    'Visa Processing Fees',
    'Labour Card / Work Permit Renewal',
    'Trade License Renewal',
    'Emirates ID Processing',
    'Medical Test / Typing Fees',
    'Government Transport & Parking',
    'Document Attestation / Notary',
    'Other Government Fee'
  ] },
  { name: 'Drivers', subcategories: [
    'Fuel',
    'Salik / Toll Charges',
    'Parking Fees',
    'Vehicle Maintenance & Repairs',
    'Traffic Fines',
    'Delivery / Courier Charges',
    'Other Driver Expense'
  ] }
];

const ICONS = {
  received: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v9M8 11l4 4 4-4M5 19h14"/></svg>',
  expense: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19v-9M8 13l4-4 4 4M5 5h14"/></svg>',
  transfer: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h14m0 0-4-4m4 4-4 4M20 17H6m0 0 4 4m-4-4 4-4"/></svg>'
};

let db = null;

let state = {
  profile: null,
  employees: [],
  transactions: [],
  reimbursements: [],
  pendingClaimAttachments: [],
  incomingTransfers: [],
  incomingTransfersError: '',
  categories: [],
  appearance: 'system',
  vendors: [],
  vendorRequests: [],
  pendingVendorExpenseDraft: null,
  companyPolicies: { receiptRequired: false, categoryMonthlyLimits: {}, floatLimits: {} },
  accountFloatLimit: null,
  currentView: 'dashboard',
  historyFilter: { type: 'all', from: null, to: null },
  reportFilter: { range: 'all', from: null, to: null },
  pendingAttachments: [],
  editingTxnId: null,
  editingEmpId: null,
  editingCategoryName: null,
  editingSubcategoryName: null,
  pendingConfirmAction: null,
  pendingConfirmRestoreSheet: null
};

let heroAnimated = false;

// ---------------------------------------------------------------------------
// IndexedDB layer
// ---------------------------------------------------------------------------

function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (e) => {
      const database = e.target.result;
      if (!database.objectStoreNames.contains('profile')) {
        database.createObjectStore('profile', { keyPath: 'id' });
      }
      if (!database.objectStoreNames.contains('employees')) {
        database.createObjectStore('employees', { keyPath: 'id', autoIncrement: true });
      }
      if (!database.objectStoreNames.contains('transactions')) {
        const txnStore = database.createObjectStore('transactions', { keyPath: 'id', autoIncrement: true });
        txnStore.createIndex('date', 'date');
      }
      if (!database.objectStoreNames.contains('settings')) {
        database.createObjectStore('settings', { keyPath: 'id' });
      }
      if (!database.objectStoreNames.contains('reimbursements')) {
        database.createObjectStore('reimbursements', { keyPath: 'id', autoIncrement: true }).createIndex('uid', 'uid');
      }
      // v3 (cloud backup): outbox of unsent changes, small key/value meta store,
      // and a uid index so the sync layer can find records by their cloud id.
      if (!database.objectStoreNames.contains('outbox')) {
        database.createObjectStore('outbox', { keyPath: 'key' });
      }
      if (!database.objectStoreNames.contains('meta')) {
        database.createObjectStore('meta', { keyPath: 'key' });
      }
      ['transactions', 'employees'].forEach((name) => {
        const store = e.target.transaction.objectStore(name);
        if (!store.indexNames.contains('uid')) store.createIndex('uid', 'uid');
      });
    };
    req.onsuccess = (e) => { db = e.target.result; resolve(db); };
    req.onerror = (e) => reject(e.target.error);
  });
}

function dbGetAll(storeName) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const req = tx.objectStore(storeName).getAll();
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function dbGetByUid(storeName, uid) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const req = tx.objectStore(storeName).index('uid').get(uid);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function dbGet(storeName, key) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const req = tx.objectStore(storeName).get(key);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function dbPut(storeName, value) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    const req = tx.objectStore(storeName).put(value);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function dbDelete(storeName, key) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    const req = tx.objectStore(storeName).delete(key);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

function dbClearAll() {
  return Promise.all(['profile', 'employees', 'transactions', 'reimbursements', 'settings', 'outbox', 'meta'].map((storeName) => new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  })));
}

function dbReplaceAll(data) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(['profile', 'employees', 'transactions', 'reimbursements', 'settings'], 'readwrite');
    const stores = {
      profile: tx.objectStore('profile'),
      employees: tx.objectStore('employees'),
      transactions: tx.objectStore('transactions'),
      reimbursements: tx.objectStore('reimbursements'),
      settings: tx.objectStore('settings')
    };

    Object.values(stores).forEach((store) => store.clear());
    if (data.profile) stores.profile.put(data.profile);
    data.employees.forEach((employee) => stores.employees.put(employee));
    data.transactions.forEach((transaction) => stores.transactions.put(transaction));
    (data.reimbursements || []).forEach((claim) => stores.reimbursements.put(claim));
    stores.settings.put({ id: 'expenseCategories', categories: data.categories });
    if (data.settings && data.settings.appearance) {
      stores.settings.put({ id: 'appearance', value: ['system', 'light', 'dark'].includes(data.settings.appearance) ? data.settings.appearance : 'system' });
    }
    if (data.settings && data.settings.companyPolicies && typeof data.settings.companyPolicies === 'object') {
      stores.settings.put({ id: 'companyPolicies', value: data.settings.companyPolicies });
    }
    if (data.settings && Array.isArray(data.settings.companyVendors)) {
      stores.settings.put({ id: 'companyVendors', vendors: data.settings.companyVendors });
    }
    if (data.settings && data.settings.accountFloatLimit !== undefined) {
      const limit = Number(data.settings.accountFloatLimit);
      stores.settings.put({ id: 'accountFloatLimit', value: Number.isFinite(limit) ? limit : null });
    }

    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('Could not restore the backup'));
    tx.onabort = () => reject(tx.error || new Error('Could not restore the backup'));
  });
}

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

function formatMoney(n) {
  const num = Number(n) || 0;
  return 'AED ' + num.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function applyAppearance(appearance) {
  if (appearance === 'system') document.documentElement.removeAttribute('data-theme');
  else document.documentElement.setAttribute('data-theme', appearance);
  try { localStorage.setItem('wofl-appearance', appearance); } catch (_) { /* theme selection remains applied for this page */ }
}

function todayISO() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function formatDate(isoDateStr) {
  const d = new Date(isoDateStr + 'T00:00:00');
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

function dateGroupLabel(isoDateStr) {
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const yesterday = new Date(today); yesterday.setDate(yesterday.getDate() - 1);
  const d = new Date(isoDateStr + 'T00:00:00');
  if (d.getTime() === today.getTime()) return 'Today';
  if (d.getTime() === yesterday.getTime()) return 'Yesterday';
  return d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'short', year: 'numeric' });
}

function truncate(str, maxLen) {
  if (!str) return '';
  return str.length > maxLen ? str.slice(0, maxLen - 1).trimEnd() + '\u2026' : str;
}

function initials(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function categoryLabel(cat) {
  return cat;
}

function defaultCategories() {
  return DEFAULT_CATEGORIES.map((category) => ({ name: category.name, subcategories: [...category.subcategories] }));
}

function normaliseCategories(categories) {
  if (!Array.isArray(categories)) return null;
  const names = new Set();
  const cleaned = [];
  for (const category of categories) {
    const name = String(category && category.name || '').trim();
    if (!name || names.has(name)) return null;
    const seenSubcategories = new Set();
    const subcategories = [];
    if (Array.isArray(category.subcategories)) {
      category.subcategories.forEach((subcategory) => {
        const cleanedSubcategory = String(subcategory || '').trim();
        if (cleanedSubcategory && !seenSubcategories.has(cleanedSubcategory)) {
          seenSubcategories.add(cleanedSubcategory);
          subcategories.push(cleanedSubcategory);
        }
      });
    }
    names.add(name);
    cleaned.push({ name, subcategories });
  }
  return cleaned;
}

function activeCategoryNames() {
  return state.categories.map((category) => category.name);
}

function subcategoriesForCategory(categoryName) {
  const category = state.categories.find((item) => item.name === categoryName);
  return category ? category.subcategories : [];
}

function reportCategories(list) {
  const categories = activeCategoryNames();
  expenseShares(list).filter((transaction) => transaction.category)
    .forEach((transaction) => {
      if (!categories.includes(transaction.category)) categories.push(transaction.category);
    });
  return categories;
}

function reportSubcategories(categoryName, list) {
  const subcategories = [...subcategoriesForCategory(categoryName)];
  expenseShares(list).filter((transaction) => transaction.category === categoryName && transaction.subcategory)
    .forEach((transaction) => {
      if (!subcategories.includes(transaction.subcategory)) subcategories.push(transaction.subcategory);
    });
  return subcategories;
}

async function saveCategories() {
  await dbPut('settings', { id: 'expenseCategories', categories: state.categories });
  Cloud.queueSettings();
}

async function requestPersistentStorage() {
  if (!navigator.storage || !navigator.storage.persist) return;
  try { await navigator.storage.persist(); } catch (_) { /* Browser storage policy decides availability. */ }
}

function typeLabel(type) {
  if (type === 'received') return 'Cash received';
  if (type === 'expense') return 'Expense';
  if (type === 'transfer') return 'Transfer';
  return type;
}

function sourceLabel(t) {
  if (t.source === 'company') return 'Company';
  return t.source === 'employee' ? `WOFL Employee \u2014 ${t.sourceEmployeeName || 'Unknown'}` : 'WOFL Bank Account';
}

function transactionAttachments(t) {
  return Array.isArray(t && t.attachments) ? t.attachments : [];
}

function attachmentIsImage(attachment) {
  return attachment && String(attachment.mime || '').startsWith('image/');
}

// Receipts that were archived by the administrator no longer exist in the cloud.
function exportableAttachments(t) {
  return transactionAttachments(t).filter((attachment) => !attachment.archived);
}

// Data for an attachment: the phone's own copy if it still has one, otherwise
// the copy that was fetched from the cloud for an export (see prepareReceiptsForExport).
function attachmentDataUrl(attachment) {
  return Cloud.exportDataUrl(attachment) || attachment.dataUrl || '';
}

// Before an export, make sure every receipt in the report is available locally in memory.
async function prepareReceiptsForExport(list) {
  const attachments = [];
  list.forEach((t) => exportableAttachments(t).forEach((attachment) => attachments.push(attachment)));
  if (!attachments.length) return;
  const needsDownload = attachments.some((a) => !a.dataUrl);
  if (needsDownload && navigator.onLine === false) {
    throw new Error('Receipts are stored in the cloud. Connect to the internet to export a report with receipts.');
  }
  await Cloud.hydrate(attachments, (done, total) => { if (needsDownload) showToast(`Preparing receipts ${done}/${total}\u2026`); });
  const missing = attachments.filter((a) => !attachmentDataUrl(a)).length;
  if (missing) throw new Error(`${missing} receipt${missing === 1 ? '' : 's'} could not be loaded. Check your connection and try again.`);
}

function safeAttachmentName(name, fallback) {
  const cleaned = String(name || fallback || 'receipt').replace(/[\\/:*?"<>|]/g, '-').trim();
  return cleaned || fallback || 'receipt';
}

function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error || new Error('Could not read file'));
    reader.readAsDataURL(file);
  });
}

async function optimizeImageFile(file) {
  const source = await fileToDataUrl(file);
  const image = new Image();
  await new Promise((resolve, reject) => { image.onload = resolve; image.onerror = reject; image.src = source; });
  const maxDimension = 1800;
  const scale = Math.min(1, maxDimension / Math.max(image.naturalWidth || image.width, image.naturalHeight || image.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round((image.naturalWidth || image.width) * scale));
  canvas.height = Math.max(1, Math.round((image.naturalHeight || image.height) * scale));
  canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
  const dataUrl = canvas.toDataURL('image/jpeg', 0.84);
  const baseName = safeAttachmentName(file.name, 'receipt').replace(/\.[^.]+$/, '');
  return { name: `${baseName}.jpg`, mime: 'image/jpeg', size: Math.round(dataUrl.length * 0.75), dataUrl };
}

// Returns an array: a large PDF is turned into one compressed image per page.
async function makeAttachments(file) {
  const isImage = file.type.startsWith('image/');
  const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
  if (!isImage && !isPdf) throw new Error('Only images and PDF files are allowed');
  if (file.size > MAX_ATTACHMENT_BYTES) throw new Error(`${file.name} is larger than 25 MB`);
  if (Cloud.enabled) return Cloud.compressFile(file);   // small, cloud-ready files (~80 KB)
  if (isImage) return [{ ...(await optimizeImageFile(file)), id: Cloud.newUid() }];
  return [{ id: Cloud.newUid(), name: safeAttachmentName(file.name, 'receipt.pdf'), mime: 'application/pdf', size: file.size, dataUrl: await fileToDataUrl(file) }];
}

let pdfJsPromise = null;

async function getPdfJs() {
  if (pdfJsPromise) return pdfJsPromise;
  if (window.pdfjsLib) {
    window.pdfjsLib.GlobalWorkerOptions.workerSrc = new URL('./lib/pdf.classic.worker.min.js', window.location.href).href;
    pdfJsPromise = Promise.resolve(window.pdfjsLib);
    return pdfJsPromise;
  }
  pdfJsPromise = import('./lib/pdf.min.mjs')
    .then((pdfjs) => {
      // The explicit URL also lets PDF.js fall back to its in-page worker
      // when a browser blocks module workers under file://.
      pdfjs.GlobalWorkerOptions.workerSrc = new URL('./lib/pdf.worker.min.mjs', window.location.href).href;
      return pdfjs;
    })
    .catch(() => null);
  return pdfJsPromise;
}

async function renderPdfBillPages(attachment, pageLimit) {
  const pdfjs = await getPdfJs();
  if (!pdfjs) return [];
  const loadDocument = () => pdfjs.getDocument({
    data: dataUrlToBytes(attachmentDataUrl(attachment)),
    disableRange: true,
    disableStream: true,
    stopAtErrors: false,
    isEvalSupported: false,
    useWorkerFetch: false
  });
  let loadingTask = loadDocument();
  let pdf;
  try {
    pdf = await loadingTask.promise;
  } catch (firstError) {
    // Some bank-generated PDFs need a clean second parser instance after
    // their cross-reference table is repaired.
    try { await loadingTask.destroy(); } catch (_) { /* no-op */ }
    loadingTask = loadDocument();
    pdf = await loadingTask.promise;
  }
  const pages = [];
  const maximumPages = Math.min(pdf.numPages, pageLimit || 30);
  for (let pageNumber = 1; pageNumber <= maximumPages; pageNumber += 1) {
    try {
      const page = await pdf.getPage(pageNumber);
      const viewport = page.getViewport({ scale: 1.65 });
      const canvas = document.createElement('canvas');
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      await page.render({ canvasContext: canvas.getContext('2d', { alpha: false }), viewport, intent: 'display' }).promise;
      pages.push({ pageNumber, dataUrl: canvas.toDataURL('image/jpeg', 0.9), width: canvas.width, height: canvas.height });
    } catch (_) {
      // Keep successfully rendered pages. A corrupt image on one PDF page
      // must not remove the rest of the bill from the export.
    }
  }

  await pdf.destroy();
  return pages;
}

async function buildAttachmentPreviews(receipts) {
  const previews = [];
  for (let receiptIndex = 0; receiptIndex < receipts.length; receiptIndex += 1) {
    const receipt = receipts[receiptIndex];
    if (attachmentIsImage(receipt.attachment)) {
      const imageData = attachmentDataUrl(receipt.attachment);
      const image = await loadCanvasImage(imageData);
      previews.push({
        ...receipt,
        receiptIndex,
        pageNumber: 1,
        dataUrl: imageData,
        width: image.naturalWidth || image.width,
        height: image.naturalHeight || image.height,
        name: receipt.attachment.name
      });
      continue;
    }
    try {
      const pages = await renderPdfBillPages(receipt.attachment);
      pages.forEach((page) => previews.push({
        ...receipt,
        receiptIndex,
        pageNumber: page.pageNumber,
        dataUrl: page.dataUrl,
        width: page.width,
        height: page.height,
        name: `${receipt.attachment.name} - page ${page.pageNumber}`,
        pdfPreview: true
      }));
    } catch (_) {
      // The original PDF remains embedded in the exported PDF even if a
      // particular viewer cannot rasterize it for an Excel preview.
    }
  }
  return previews;
}

function renderPendingAttachments() {
  const container = document.getElementById('txnReceiptPreview');
  const isExpense = getActiveTxnType() === 'expense';
  document.getElementById('txnReceipt').required = isExpense && !!state.companyPolicies.receiptRequired && state.pendingAttachments.length === 0;
  container.innerHTML = '';
  state.pendingAttachments.forEach((attachment, index) => {
    const card = document.createElement('div');
    card.className = 'receipt-preview-card';
    if (attachment.archived) {
      const note = document.createElement('div');
      note.className = 'receipt-preview-file';
      note.textContent = 'Archived by admin';
      card.appendChild(note);
    } else if (attachmentIsImage(attachment)) {
      const image = document.createElement('img');
      image.alt = attachment.name;
      if (attachment.dataUrl) {
        image.src = attachment.dataUrl;
      } else {
        // Photo lives in the cloud: load it when this sheet is opened.
        card.classList.add('receipt-loading');
        Cloud.imageUrl(attachment).then((url) => { if (url) image.src = url; card.classList.remove('receipt-loading'); })
          .catch(() => { card.classList.remove('receipt-loading'); card.classList.add('receipt-offline'); image.alt = 'Receipt not available offline'; });
      }
      card.appendChild(image);
    } else {
      const pdf = document.createElement('div');
      pdf.className = 'receipt-preview-file';
      pdf.textContent = 'PDF bill';
      card.appendChild(pdf);
    }
    const name = document.createElement('p');
    name.className = 'receipt-preview-name';
    name.textContent = attachment.name;
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'receipt-remove';
    remove.dataset.attachmentIndex = String(index);
    remove.setAttribute('aria-label', `Remove ${attachment.name}`);
    remove.textContent = '\u00d7';
    card.append(name, remove);
    container.appendChild(card);
  });
}

async function handleReceiptInput(e) {
  const input = e.target;
  const files = Array.from(input.files || []);
  if (!files.length) return;
  try {
    const attachmentLists = await Promise.all(files.map(makeAttachments));
    state.pendingAttachments.push(...attachmentLists.flat());
    renderPendingAttachments();
    scheduleVendorExpenseDraftSave();
  } catch (err) {
    showToast(err && err.message ? err.message : 'Could not add this receipt');
  } finally {
    input.value = '';
  }
}

function entryTitle(t) {
  if (t.type === 'received') {
    if (t.source === 'company') return 'Payment from company';
    if (t.source === 'transfer') return `Transfer received from ${t.sourceEmployeeName || 'team member'}`;
    return t.source === 'employee' ? `Cash received from ${t.sourceEmployeeName || 'employee'}` : 'Cash received';
  }
  if (t.type === 'expense') return window.woflMixed(t) ? 'Mixed' : t.subcategory || categoryLabel(t.category);
  if (t.type === 'transfer') return 'Transfer to ' + (t.employeeName || 'employee');
  return '';
}

function balanceTransactions(transactions) {
  return transactions.flatMap((entry) => {
    // A new expense has left the cash box already, so pending and returned ones stay deducted until rejected.
    if (entry.approvalIsNew && entry.approvalStatus === 'rejected') return [];
    if (entry.type === 'transfer' && ['rejected', 'cancelled'].includes(entry.transferStatus)) return [];
    return [!entry.approvalIsNew && ['pending', 'needs_changes'].includes(entry.approvalStatus) && entry.approvalSnapshot ? entry.approvalSnapshot : entry];
  });
}

function computeTotals(transactions) {
  let received = 0, expenses = 0, transferred = 0;
  balanceTransactions(transactions).forEach((t) => {
    if (t.type === 'received') received += t.amount;
    else if (t.type === 'expense') expenses += t.amount;
    else if (t.type === 'transfer') transferred += t.amount;
  });
  return { received, expenses, transferred, balance: received - expenses - transferred };
}

// Expense money that the admin has not accepted yet.
function unconfirmedTotal(transactions) {
  return transactions.filter((t) => t.type === 'expense' && t.approvalIsNew && ['pending', 'needs_changes'].includes(t.approvalStatus))
    .reduce((s, t) => s + t.amount, 0);
}

// One row per category share, so a mixed invoice counts under each of its categories.
function expenseShares(list) {
  return balanceTransactions(list).filter((t) => t.type === 'expense').flatMap((t) => window.woflSplit(t));
}

function sumByCategory(list, category) {
  return expenseShares(list).filter((s) => s.category === category).reduce((n, s) => n + s.amount, 0);
}

function sumBySubcategory(list, category, subcategory) {
  return expenseShares(list).filter((s) => s.category === category && s.subcategory === subcategory).reduce((n, s) => n + s.amount, 0);
}

function sortTransactionsDesc(list) {
  return [...list].sort((a, b) => {
    if (a.date !== b.date) return a.date < b.date ? 1 : -1;
    return (b.createdAt || '').localeCompare(a.createdAt || '');
  });
}

function rangeLabel(range) {
  if (!range.from && !range.to) return 'All time';
  if (range.from && range.to) return `${formatDate(range.from)} \u2013 ${formatDate(range.to)}`;
  if (range.from) return `From ${formatDate(range.from)}`;
  return `Until ${formatDate(range.to)}`;
}

function filterByRange(transactions, range) {
  return transactions.filter((t) => {
    if (range.from && t.date < range.from) return false;
    if (range.to && t.date > range.to) return false;
    return true;
  });
}

function getReportRange() {
  const r = state.reportFilter.range;
  const today = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

  if (r === 'month') {
    return { from: iso(new Date(today.getFullYear(), today.getMonth(), 1)), to: iso(today) };
  }
  if (r === 'lastmonth') {
    const from = new Date(today.getFullYear(), today.getMonth() - 1, 1);
    const to = new Date(today.getFullYear(), today.getMonth(), 0);
    return { from: iso(from), to: iso(to) };
  }
  if (r === 'custom') {
    return { from: state.reportFilter.from || null, to: state.reportFilter.to || null };
  }
  return { from: null, to: null };
}

function showToast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => el.classList.add('hidden'), 2200);
}

// ---------------------------------------------------------------------------
// Complete backup + restore
// ---------------------------------------------------------------------------

const BACKUP_FORMAT = 'wofl-petty-cash-backup';
const BACKUP_VERSION = 5;

function buildBackup() {
  const cloudStatus = Cloud.getStatus();
  // Attachments are stored in each transaction as data URLs, so this JSON file
  // contains the original receipt images and PDFs as well as the ledger data.
  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    ownerId: cloudStatus.signedIn ? cloudStatus.userId : null,
    data: {
      profile: state.profile,
      employees: state.employees,
      transactions: state.transactions,
      reimbursements: state.reimbursements,
      categories: state.categories,
      settings: {
        appearance: state.appearance,
        companyPolicies: state.companyPolicies,
        companyVendors: state.vendors,
        accountFloatLimit: state.accountFloatLimit
      }
    }
  };
}

function validateBackup(backup) {
  if (!backup || typeof backup !== 'object' || backup.format !== BACKUP_FORMAT || ![1, 2, 3, 4, BACKUP_VERSION].includes(backup.version)) {
    throw new Error('This is not a compatible WOFL Petty Cash backup file');
  }
  if (backup.ownerId !== undefined && backup.ownerId !== null
    && (typeof backup.ownerId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(backup.ownerId))) {
    throw new Error('This backup has invalid account ownership data');
  }
  const data = backup.data;
  if (!data || typeof data !== 'object' || !Array.isArray(data.employees) || !Array.isArray(data.transactions)) {
    throw new Error('This backup file is incomplete');
  }
  if (data.profile !== null && (typeof data.profile !== 'object' || data.profile.id !== 'self')) {
    throw new Error('This backup has invalid profile data');
  }
  if (data.employees.some((employee) => !employee || typeof employee !== 'object' || !Number.isFinite(employee.id))) {
    throw new Error('This backup has invalid employee data');
  }
  if (data.transactions.some((transaction) => !transaction || typeof transaction !== 'object' || !Number.isFinite(transaction.id))) {
    throw new Error('This backup has invalid transaction data');
  }
  if (data.reimbursements !== undefined && (!Array.isArray(data.reimbursements)
    || data.reimbursements.some((claim) => !claim || typeof claim !== 'object' || !Number.isFinite(claim.id)))) {
    throw new Error('This backup has invalid reimbursement data');
  }
  if (data.settings !== undefined && (typeof data.settings !== 'object' || data.settings === null || Array.isArray(data.settings))) {
    throw new Error('This backup has invalid settings data');
  }
  const categories = backup.version === 1 ? defaultCategories() : normaliseCategories(data.categories);
  if (!categories) throw new Error('This backup has invalid category data');
  return { ...data, reimbursements: data.reimbursements || [], categories, backupOwnerId: backup.ownerId || null };
}

function downloadBackup() {
  try {
    const backup = buildBackup();
    downloadBlob(new Blob([JSON.stringify(backup)], { type: 'application/json' }), `WOFL-Petty-Cash-Backup-${todayISO()}.json`, 'application/json');
    showToast('Complete backup downloaded');
  } catch (_) {
    showToast('Could not create backup file');
  }
}

async function handleRestoreBackupFile(e) {
  const file = e.target.files && e.target.files[0];
  e.target.value = '';
  if (!file) return;

  let data;
  try {
    data = validateBackup(JSON.parse(await file.text()));
  } catch (err) {
    showToast(err.message || 'Could not read backup file');
    return;
  }

  const cloudStatus = Cloud.getStatus();
  if (data.backupOwnerId && (!cloudStatus.signedIn || cloudStatus.userId !== data.backupOwnerId)) {
    showToast(cloudStatus.signedIn
      ? 'This backup belongs to a different account. Sign in to its original account before restoring.'
      : 'Sign in to the account that created this backup before restoring.');
    return;
  }

  const attachmentCount = data.transactions.reduce((count, transaction) => count + transactionAttachments(transaction).length, 0)
    + data.reimbursements.reduce((count, claim) => count + transactionAttachments(claim).length, 0);
  const ownershipWarning = data.backupOwnerId ? '' : ' This older or offline backup does not identify an account; while signed in, its data may sync to the current account.';
  openConfirmOverSheet(null, 'Restore this backup?', `This will replace all current data on this device with ${data.transactions.length} entries, ${data.reimbursements.length} reimbursement claim${data.reimbursements.length === 1 ? '' : 's'}, ${data.employees.length} employees, and ${attachmentCount} attached bill${attachmentCount === 1 ? '' : 's'}.${ownershipWarning}`, async () => {
    try {
      await dbReplaceAll(data);
      state.profile = data.profile;
      state.employees = data.employees;
      state.transactions = data.transactions;
      state.reimbursements = data.reimbursements;
      state.vendors = data.settings && Array.isArray(data.settings.companyVendors) ? data.settings.companyVendors : [];
      state.pendingClaimAttachments = [];
      state.categories = data.categories;
      if (data.settings) {
        if (['system', 'light', 'dark'].includes(data.settings.appearance)) {
          state.appearance = data.settings.appearance;
          applyAppearance(state.appearance);
        }
        if (data.settings.companyPolicies && typeof data.settings.companyPolicies === 'object') {
          state.companyPolicies = data.settings.companyPolicies;
        }
        if (Array.isArray(data.settings.companyVendors)) state.vendors = data.settings.companyVendors;
        if (data.settings.accountFloatLimit !== undefined) {
          const limit = Number(data.settings.accountFloatLimit);
          state.accountFloatLimit = Number.isFinite(limit) ? limit : null;
        }
      }
      state.pendingAttachments = [];
      state.editingTxnId = null;
      state.editingEmpId = null;
      heroAnimated = false;
      if (state.profile) showMainApp();
      else showSetup();
      Cloud.afterRestore();
      showToast('Backup restored successfully');
    } catch (_) {
      showToast('Could not restore backup');
    }
  });
}

// ---------------------------------------------------------------------------
// Bootstrap
// ---------------------------------------------------------------------------

async function loadStateFromDb() {
  state.profile = await dbGet('profile', 'self');
  state.employees = await dbGetAll('employees');
  state.transactions = await dbGetAll('transactions');
  state.reimbursements = await dbGetAll('reimbursements');
  const categorySettings = await dbGet('settings', 'expenseCategories');
  const storedCategories = normaliseCategories(categorySettings && categorySettings.categories);
  state.categories = storedCategories || defaultCategories();
  const appearance = await dbGet('settings', 'appearance');
  state.appearance = ['system', 'light', 'dark'].includes(appearance && appearance.value) ? appearance.value : 'system';
  const policySettings = await dbGet('settings', 'companyPolicies');
  const vendorSettings = await dbGet('settings', 'companyVendors');
  const vendorRequestSettings = await dbGet('settings', 'vendorRequests');
  const vendorDraftSetting = await dbGet('settings', 'pendingVendorExpenseDraft');
  state.vendors = vendorSettings && Array.isArray(vendorSettings.vendors) ? vendorSettings.vendors : [];
  state.vendorRequests = vendorRequestSettings && Array.isArray(vendorRequestSettings.requests) ? vendorRequestSettings.requests : [];
  state.pendingVendorExpenseDraft = vendorDraftSetting && vendorDraftSetting.value && typeof vendorDraftSetting.value === 'object'
    ? vendorDraftSetting.value : null;
  const savedPolicies = policySettings && policySettings.value && typeof policySettings.value === 'object'
    ? policySettings.value : {};
  state.companyPolicies = {
    receiptRequired: !!savedPolicies.receiptRequired,
    categoryMonthlyLimits: savedPolicies.categoryMonthlyLimits || {},
    floatLimits: {}
  };
  if (Object.keys(savedPolicies.floatLimits || {}).length) {
    await dbPut('settings', { id: 'companyPolicies', value: state.companyPolicies });
  }
  const floatSetting = await dbGet('settings', 'accountFloatLimit');
  state.accountFloatLimit = floatSetting && Number.isFinite(Number(floatSetting.value)) ? Number(floatSetting.value) : null;
  applyAppearance(state.appearance);
  // Writing the defaults is not a user edit, so it must not be queued for upload
  // (it would otherwise overwrite the categories/profile already in the cloud).
  if (!storedCategories) await dbPut('settings', { id: 'expenseCategories', categories: state.categories });
}

async function init() {
  await openDB();
  Cloud.attach(cloudHost);
  await loadStateFromDb();

  bindEvents();
  registerServiceWorker();
  requestPersistentStorage();
  Cloud.onStatus(renderCloudStatus);
  if (Cloud.enabled) applyCloudWording();

  if (Cloud.enabled) {
    const recovery = await Cloud.processRecoveryRedirect();
    if (recovery.active) {
      showPasswordRecovery(recovery.error);
      return;
    }
    if (await ensureCloudSession()) await startCloud();
  }

  if (!state.profile) {
    showSetup();
  } else {
    showMainApp();
    const tab = window.location.hash.slice(1);
    if (tab) { const b = document.querySelector(`.navitem[data-nav="${tab}"]`); if (b) b.click(); }
  }
  renderCloudStatus(Cloud.getStatus());
}

// ---------------------------------------------------------------------------
// Cloud: sign-in, first backup, status display
// ---------------------------------------------------------------------------

const cloudHost = {
  dbGet, dbGetAll, dbPut, dbDelete, dbGetByUid,
  renderPdfPages: (attachment, maxPages) => renderPdfBillPages(attachment, maxPages),
  // Called after a sync brought changes in from the cloud.
  async reloadState() {
    await loadStateFromDb();
    const mainVisible = !document.getElementById('mainApp').classList.contains('hidden');
    const setupVisible = !document.getElementById('setupScreen').classList.contains('hidden');
    if (state.profile && setupVisible) { showMainApp(); return; }
    if (mainVisible) { updateProfileInitials(); renderCurrentView(); }
  },
  async reloadTransfers() {
    if (!Cloud.getStatus().signedIn) {
      state.incomingTransfers = [];
      state.incomingTransfersError = '';
    } else {
      try {
        state.incomingTransfers = await Cloud.incomingTransfers();
        state.incomingTransfersError = '';
      } catch (error) {
        state.incomingTransfers = [];
        state.incomingTransfersError = `Could not load incoming transfers: ${error.message || error}`;
      }
    }
    if (!document.getElementById('mainApp').classList.contains('hidden') && state.currentView === 'dashboard') {
      renderIncomingTransfers();
    }
  },
  // Another account's data was on this phone and the user agreed to replace it.
  async wipeLocal() {
    await Promise.all(['profile', 'employees', 'transactions', 'reimbursements', 'settings', 'outbox'].map((name) => new Promise((resolve, reject) => {
      const tx = db.transaction(name, 'readwrite');
      tx.objectStore(name).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    })));
    await loadStateFromDb();
  }
};

let authMode = 'signin';
let authResolver = null;

function ensureCloudSession() {
  if (Cloud.storedSession()) return Promise.resolve(true);
  return new Promise((resolve) => { authResolver = resolve; showAuthScreen(); });
}

async function startCloud() {
  const adopted = await Cloud.adoptPhone({
    confirmReplace: async (waiting) => window.confirm(
      'This phone still holds data from a different account.' + (waiting ? ` ${waiting} change${waiting === 1 ? '' : 's'} from that account never reached the cloud and will be lost.` : '') +
      '\n\nReplace it with the data of the account you just signed in to?')
  });
  if (adopted === 'cancelled') {
    if (await ensureCloudSession()) await startCloud();
    return;
  }
  await loadStateFromDb();
  // A brand-new phone: fetch the profile first so the person doesn't see the setup form.
  if (!state.profile && navigator.onLine) {
    setCloudOverlay({ title: 'Loading your data\u2026', text: 'Getting your entries from the cloud.', progress: null });
    await Cloud.syncNow({ pullOnly: true });
    hideCloudOverlay();
    await loadStateFromDb();
  }
  const info = await Cloud.legacyInfo();
  if (info) await showFirstBackupPrompt(info);
  Cloud.start();
}

// Screens written for the old local-only app say things that are no longer true once the cloud is on.
function applyCloudWording() {
  const set = (selector, text) => { const el = document.querySelector(selector); if (el) el.textContent = text; };
  set('.backup-zone > p:first-of-type', 'Download a copy of your details, team and entries as a file. Receipt photos live in the cloud, so they are not inside this file. Restore it on this or another phone whenever needed.');
  set('.backup-zone .backup-note', 'Restoring replaces the data currently on this phone; entries already in the cloud sync back automatically.');
  set('.danger-zone h3', 'Remove data from this phone');
  set('.danger-zone > p', 'Removes entries, reimbursement claims, employees and receipts from this phone and signs you out. Your cloud copy is not touched \u2014 sign in again to load it back.');
  set('#btnResetAll', 'Remove data from this phone');
  set('.app-version', 'WOFL Petty Cash Tracking \u00b7 backed up to the cloud');
}

function showAuthScreen() {
  document.getElementById('setupScreen').classList.add('hidden');
  document.getElementById('mainApp').classList.add('hidden');
  hideCloudOverlay();
  document.getElementById('authScreen').classList.remove('hidden');
  document.getElementById('authForm').classList.remove('hidden');
  document.getElementById('passwordRecoveryForm').classList.add('hidden');
  setAuthMode('signin');
  document.getElementById('btnAuthOffline').classList.toggle('hidden', navigator.onLine !== false);
  document.getElementById('authSignupToggleWrap').classList.toggle('hidden', Cloud.cfg.allowSignUp === false);
}

function showPasswordRecovery(error) {
  document.getElementById('setupScreen').classList.add('hidden');
  document.getElementById('mainApp').classList.add('hidden');
  document.getElementById('authScreen').classList.remove('hidden');
  document.getElementById('authTitle').textContent = 'Choose a new password';
  document.getElementById('authForm').classList.add('hidden');
  document.getElementById('passwordRecoveryForm').classList.remove('hidden');
  const message = document.getElementById('recoveryMessage');
  message.textContent = error || '';
  message.classList.toggle('hidden', !error);
  message.classList.toggle('auth-ok', false);
  document.getElementById('recoveryPasswordField').classList.toggle('hidden', !!error);
  document.getElementById('btnSaveNewPassword').classList.toggle('hidden', !!error);
  document.getElementById('btnRecoveryBack').classList.toggle('hidden', !error);
}

function setAuthMode(mode) {
  authMode = mode;
  const signup = mode === 'signup';
  document.getElementById('authTitle').textContent = signup ? 'Create your account' : 'Sign in';
  document.getElementById('btnAuthSubmit').textContent = signup ? 'Create account' : 'Sign in';
  document.getElementById('btnAuthToggle').textContent = signup ? 'I already have an account \u2014 sign in' : 'New here? Create an account';
  document.getElementById('authCodeField').classList.toggle('hidden', !signup);
  document.getElementById('authCode').required = signup;
  document.getElementById('authPassword').autocomplete = signup ? 'new-password' : 'current-password';
  setAuthMessage('');
}

function setAuthMessage(text, ok) {
  const el = document.getElementById('authMessage');
  el.textContent = text || '';
  el.classList.toggle('hidden', !text);
  el.classList.toggle('auth-ok', !!ok);
}

function friendlyAuthError(err) {
  const msg = String((err && err.message) || err || '');
  if (/invalid login/i.test(msg)) return 'Wrong email or password.';
  if (/already registered|already been registered/i.test(msg)) return 'That email already has an account \u2014 sign in instead.';
  if (/password/i.test(msg) && /6|short|weak/i.test(msg)) return 'Password must be at least 6 characters.';
  if (/failed to fetch|network|load failed/i.test(msg)) return 'No internet connection. Connect and try again.';
  if (/email.*not confirmed/i.test(msg)) return 'Please confirm your email first (check your inbox), then sign in.';
  return msg || 'Something went wrong. Please try again.';
}

async function handleAuthSubmit(e) {
  e.preventDefault();
  const button = document.getElementById('btnAuthSubmit');
  const label = button.textContent;
  button.disabled = true; button.textContent = 'Please wait\u2026';
  setAuthMessage('');
  try {
    const id = document.getElementById('authEmail').value;
    const password = document.getElementById('authPassword').value;
    if (authMode === 'signup') {
      const result = await Cloud.signUp(id, password, document.getElementById('authCode').value);
      if (result.needsConfirmation) {
        setAuthMode('signin');
        setAuthMessage('Account created. Check your email to confirm it, then sign in.', true);
        return;
      }
    } else {
      await Cloud.signIn(id, password);
    }
    document.getElementById('authScreen').classList.add('hidden');
    document.getElementById('authPassword').value = '';
    const done = authResolver; authResolver = null;
    if (done) await done(true);
  } catch (err) {
    setAuthMessage(friendlyAuthError(err));
  } finally {
    button.disabled = false;
    if (button.textContent === 'Please wait\u2026') button.textContent = label;
  }
}

async function handlePasswordReset() {
  if (!Cloud.enabled) {
    setAuthMessage('Password reset is available when cloud sign-in is configured.');
    return;
  }
  try {
    await Cloud.resetPassword(document.getElementById('authEmail').value);
    setAuthMessage('If an account exists for that email, a password reset link has been sent.', true);
  } catch (error) {
    setAuthMessage(error.message || 'Could not send the password reset email.');
  }
}

async function handlePasswordRecoverySubmit(event) {
  event.preventDefault();
  const button = document.getElementById('btnSaveNewPassword');
  const message = document.getElementById('recoveryMessage');
  button.disabled = true;
  button.textContent = 'Saving…';
  message.textContent = '';
  message.classList.add('hidden');
  try {
    await Cloud.updatePassword(document.getElementById('recoveryPassword').value);
    await Cloud.signOut();
    openSignIn();
    setAuthMessage('Password updated. Sign in with your new password.', true);
  } catch (error) {
    message.textContent = error.message || 'Could not update the password.';
    message.classList.remove('hidden');
  } finally {
    button.disabled = false;
    button.textContent = 'Save new password';
  }
}

// Used by the banner / profile card when the person skipped sign-in or signed out.
function openSignIn() {
  authResolver = async () => {
    await startCloud();
    if (state.profile) showMainApp(); else showSetup();
    renderCloudStatus(Cloud.getStatus());
  };
  showAuthScreen();
}

async function handleSignOut() {
  const waiting = await Cloud.pendingCount();
  const message = waiting
    ? `${waiting} change${waiting === 1 ? ' hasn\u2019t' : 's haven\u2019t'} reached the cloud yet. Connect to the internet and tap Sync now first, or they stay only on this phone.`
    : 'Your data stays safe in the cloud and loads again when you sign in.';
  openConfirmOverSheet(null, 'Sign out?', message, async () => {
    await Cloud.signOut();
    openSignIn();
  });
}

function setCloudOverlay(opts) {
  const overlay = document.getElementById('cloudOverlay');
  overlay.classList.remove('hidden');
  document.getElementById('cloudOverlayTitle').textContent = opts.title || '';
  document.getElementById('cloudOverlayText').textContent = opts.text || '';
  const bar = document.getElementById('cloudOverlayProgress');
  bar.classList.toggle('hidden', opts.progress === null || opts.progress === undefined);
  if (typeof opts.progress === 'number') document.getElementById('cloudOverlayBar').style.width = `${Math.round(opts.progress * 100)}%`;
  document.getElementById('cloudOverlayActions').classList.toggle('hidden', !opts.actions);
  document.getElementById('btnBackupFirst').classList.toggle('hidden', !opts.backupFirst);
  document.getElementById('btnStartBackup').classList.toggle('hidden', !opts.start);
  document.getElementById('btnOverlayDone').classList.toggle('hidden', !opts.done);
  document.getElementById('cloudOverlayNote').classList.toggle('hidden', !opts.note);
  holdScreenAwake(!!opts.note);
  lockBodyScroll();
}

let wakeLock = null;
async function holdScreenAwake(on) {
  try {
    if (on && !wakeLock && navigator.wakeLock) {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => { wakeLock = null; });
    } else if (!on && wakeLock) {
      await wakeLock.release(); wakeLock = null;
    }
  } catch (_) { /* not supported on this WebView: the on-screen note still tells people to keep it open */ }
}
document.addEventListener('visibilitychange', () => {
  const working = !document.getElementById('cloudOverlay').classList.contains('hidden') && !document.getElementById('cloudOverlayNote').classList.contains('hidden');
  if (document.visibilityState === 'visible' && working) holdScreenAwake(true);
});

function hideCloudOverlay() {
  holdScreenAwake(false);
  document.getElementById('cloudOverlay').classList.add('hidden');
  if (document.getElementById('modalOverlay').classList.contains('hidden')) unlockBodyScroll();
}

// Shown once, before the first upload, when the phone already holds entries.
function showFirstBackupPrompt(info) {
  return new Promise((resolve) => {
    setCloudOverlay({
      title: 'Back up this phone',
      text: `Found ${info.entries} entr${info.entries === 1 ? 'y' : 'ies'} and ${info.receipts} receipt${info.receipts === 1 ? '' : 's'} saved on this phone. They will be copied to the cloud so you can use any phone.\n\nReceipt photos are shrunk to save space, then removed from this phone once they are safely uploaded.`,
      progress: null, actions: true, backupFirst: info.receipts > 0, start: true, note: false
    });
    document.getElementById('btnStartBackup').onclick = () => { setCloudOverlay({ title: 'Backing up\u2026', text: 'Starting\u2026', progress: 0, note: true }); resolve(); };
  });
}

function renderCloudStatus(st) {
  const cloud = Cloud.enabled;
  const zone = document.getElementById('cloudZone');
  if (zone) zone.classList.toggle('hidden', !cloud);
  if (!cloud) return;

  // --- first backup / progress overlay
  if (st.migration) {
    const m = st.migration;
    const total = Math.max(1, m.entriesTotal + m.receiptsTotal);
    if (m.stage === 'working') {
      setCloudOverlay({
        title: 'Backing up\u2026',
        text: `${m.entriesDone} of ${m.entriesTotal} entries \u00b7 ${m.receiptsDone} of ${m.receiptsTotal} receipts`,
        progress: (m.entriesDone + m.receiptsDone) / total, note: true
      });
    } else if (m.stage === 'done') {
      const verify = m.verify ? `\n\nCloud now holds ${m.verify.cloudEntries} entries.` : '';
      setCloudOverlay({
        title: 'Backup complete',
        text: `${m.entriesTotal} entr${m.entriesTotal === 1 ? 'y' : 'ies'} and ${m.receiptsTotal} receipt${m.receiptsTotal === 1 ? '' : 's'} are safe in the cloud. Receipt photos were removed from this phone to free up space.${verify}`,
        progress: 1, actions: true, done: true, note: false
      });
    }
  }

  // --- profile card
  const line = document.getElementById('cloudStatusLine');
  const detail = document.getElementById('cloudStatusDetail');
  const dot = document.getElementById('cloudDot');
  const labels = { syncing: 'Syncing\u2026', synced: 'Backed up', offline: 'Offline', approval: 'Waiting for approval', rejected: 'Account rejected', error: 'Needs attention', 'signed-out': 'Not signed in' };
  let tone = 'ok';
  if (['offline', 'approval', 'signed-out'].includes(st.phase) || (st.pending && st.phase !== 'syncing')) tone = 'warn';
  if (['error', 'rejected'].includes(st.phase)) tone = 'bad';
  if (line) {
    line.textContent = st.pending && st.phase === 'synced' ? `${st.pending} waiting to upload` : (labels[st.phase] || 'Ready');
    dot.className = `cloud-dot cloud-dot-${tone}`;
    const parts = [];
    if (st.email) parts.push(st.email);
    if (st.lastSyncAt) parts.push(`last synced ${new Date(st.lastSyncAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`);
    if (st.pending) parts.push(`${st.pending} change${st.pending === 1 ? '' : 's'} not yet uploaded`);
    if (st.message) parts.push(st.message);
    detail.textContent = parts.join(' \u00b7 ');
    document.getElementById('btnSyncNow').classList.toggle('hidden', !st.signedIn);
    document.getElementById('btnSignOut').classList.toggle('hidden', !st.signedIn);
    document.getElementById('btnSignInCloud').classList.toggle('hidden', !!st.signedIn);
    document.getElementById('navAdmin').classList.toggle('hidden', !st.isAdmin);
    document.getElementById('btnAdminLink').classList.toggle('hidden', !st.isAdmin || !!window.Capacitor);
  }
  if (!document.getElementById('syncQueue').classList.contains('hidden')) renderSyncQueue();

  // --- banner above every screen, only when something needs the person's attention
  const banner = document.getElementById('syncBanner');
  let text = '';
  let showSignIn = false;
  if (st.phase === 'signed-out' && !st.signedIn) { text = 'Not signed in \u2014 your data is not being backed up.'; showSignIn = true; }
  else if (st.phase === 'approval') text = 'Waiting for the administrator to approve your account. Your data is safe on this phone.';
  else if (st.phase === 'rejected') text = st.message || 'Your account request was rejected. Contact your administrator.';
  else if (st.phase === 'offline' && st.pending) text = `Offline \u2014 ${st.pending} change${st.pending === 1 ? '' : 's'} will upload when you are back online.`;
  else if (st.phase === 'error' && st.message) text = st.message;
  banner.classList.toggle('hidden', !text);
  document.getElementById('syncBannerText').textContent = text;
  document.getElementById('btnBannerSignIn').classList.toggle('hidden', !showSignIn);
}

async function renderSyncQueue() {
  const queue = document.getElementById('syncQueue');
  if (!queue || !Cloud.enabled) return;
  queue.textContent = 'Loading queued changes…';
  try {
    const items = await Cloud.pendingDetails();
    queue.replaceChildren();
    if (!items.length) {
      queue.textContent = 'Everything is up to date.';
      return;
    }
    const labels = { txn: 'Entry', claim: 'Reimbursement claim', emp: 'Team member', settings: 'Profile and categories' };
    items.forEach((item) => {
      const card = document.createElement('article');
      card.className = 'sync-queue-item';
      const title = document.createElement('strong');
      title.textContent = labels[item.kind] || 'Change';
      const detail = document.createElement('p');
      const summary = item.summary || `Reference ${String(item.uid || '').slice(0, 8)}`;
      const queuedAt = item.queuedAt ? ` · queued ${new Date(item.queuedAt).toLocaleString()}` : '';
      detail.textContent = item.error
        ? `${summary}${queuedAt} · needs attention after ${item.attempts} attempt${item.attempts === 1 ? '' : 's'}: ${item.error}`
        : `${summary}${queuedAt} · waiting to upload`;
      card.append(title, detail);
      if (item.error) {
        const retry = document.createElement('button');
        retry.type = 'button';
        retry.className = 'btn btn-secondary btn-small';
        retry.textContent = 'Retry this item';
        retry.addEventListener('click', async () => {
          retry.disabled = true;
          try { await Cloud.retryPending(item.key); }
          catch (error) { detail.textContent = `Could not retry: ${error.message || error}`; retry.disabled = false; }
        });
        card.appendChild(retry);
      }
      queue.appendChild(card);
    });
  } catch (error) {
    queue.textContent = `Could not load queued changes: ${error.message || error}`;
  }
}

function registerServiceWorker() {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(() => { /* file:// or offline first run — fine, app still works */ });
  }
}

function showSetup() {
  document.getElementById('setupScreen').classList.remove('hidden');
  document.getElementById('mainApp').classList.add('hidden');
}

function showMainApp() {
  document.getElementById('setupScreen').classList.add('hidden');
  document.getElementById('mainApp').classList.remove('hidden');
  updateProfileInitials();
  navigateTo('dashboard');
}

function updateProfileInitials() {
  if (state.profile && state.profile.fullName) {
    document.getElementById('profileInitials').textContent = initials(state.profile.fullName);
  }
}

// ---------------------------------------------------------------------------
// Navigation
// ---------------------------------------------------------------------------

function navigateTo(viewName) {
  state.currentView = viewName;
  document.querySelectorAll('.view').forEach((v) => v.classList.add('hidden'));
  document.getElementById('view-' + viewName).classList.remove('hidden');
  document.querySelectorAll('.navitem').forEach((n) => n.classList.toggle('navitem-active', n.dataset.nav === viewName));
  renderCurrentView();
  window.scrollTo(0, 0);
}

function renderCurrentView() {
  if (state.currentView === 'dashboard') renderDashboard();
  if (state.currentView === 'history') renderHistory();
  if (state.currentView === 'employees') renderEmployees();
  if (state.currentView === 'reports') renderReports();
  if (state.currentView === 'profile') renderProfile();
}

// ---------------------------------------------------------------------------
// Entry card builder (shared by Dashboard + History)
// ---------------------------------------------------------------------------

function buildEntryCard(t, opts) {
  opts = opts || {};
  const showDate = opts.showDate !== false;

  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'entry-card entry-' + t.type;

  const badge = document.createElement('div');
  badge.className = 'entry-badge';
  badge.innerHTML = ICONS[t.type] || '';

  const body = document.createElement('div');
  body.className = 'entry-body';
  const title = document.createElement('p');
  title.className = 'entry-title';
  title.textContent = entryTitle(t);
  const meta = document.createElement('p');
  meta.className = 'entry-meta';
  const metaText = showDate ? formatDate(t.date) : truncate(t.notes, 46);
  const attachmentCount = transactionAttachments(t).length;
  meta.textContent = metaText + (attachmentCount ? ` \u00b7 ${attachmentCount} bill${attachmentCount === 1 ? '' : 's'} attached` : '');
  if (!metaText) meta.classList.add('hidden');
  body.append(title, meta);
  if (t.type === 'expense' && window.woflSplit(t).length > 1) {
    const detail = document.createElement('p');
    detail.className = 'entry-meta entry-split';
    detail.textContent = window.woflSplitText(t);
    body.appendChild(detail);
  }
  if (t.approvalStatus) {
    const status = document.createElement('p');
    status.className = `entry-approval-status entry-approval-${t.approvalStatus}`;
    if (t.approvalStatus === 'pending') status.textContent = t.approvalAction === 'delete' ? 'Deletion waiting for approval'
      : t.approvalIsNew ? 'Unconfirmed · waiting for admin approval' : 'Change waiting for approval';
    else if (t.approvalStatus === 'needs_changes') status.textContent = `Sent back for correction${t.approvalReason ? `: ${t.approvalReason}` : ''}`;
    else if (t.approvalStatus === 'rejected') status.textContent = `Rejected${t.approvalReason ? `: ${t.approvalReason}` : ''}`;
    else status.textContent = t.corrections && t.corrections.length ? `Corrected and approved${t.approvalReason ? `: ${t.approvalReason}` : ''}` : 'Approved';
    body.appendChild(status);
    if (t.approvalStatus === 'approved') (t.corrections || []).forEach((c) => {
      const change = document.createElement('p');
      change.className = 'entry-meta entry-split';
      change.textContent = `${c.field}: ${c.from || 'empty'} → ${c.to || 'empty'}`;
      body.appendChild(change);
    });
  }
  if (t.transferStatus) {
    const status = document.createElement('p');
    status.className = `entry-approval-status entry-transfer-${t.transferStatus}`;
    if (t.transferStatus === 'uploading') status.textContent = 'Waiting to sync for recipient confirmation';
    else if (t.transferStatus === 'pending') status.textContent = 'Waiting for recipient confirmation';
    else if (t.transferStatus === 'confirmed') status.textContent = 'Recipient confirmed receipt';
    else if (t.transferStatus === 'rejected') status.textContent = `Recipient declined${t.transferReason ? `: ${t.transferReason}` : ''}`;
    else if (t.transferStatus === 'cancelled') status.textContent = 'Transfer cancelled';
    body.appendChild(status);
  }

  const amount = document.createElement('p');
  amount.className = 'entry-amount';
  amount.textContent = (t.type === 'received' ? '+' : '-') + formatMoney(t.amount);

  btn.append(badge, body, amount);
  btn.addEventListener('click', () => openTransactionModal(t.id));
  return btn;
}

function renderFlatEntryList(container, transactions) {
  container.innerHTML = '';
  transactions.forEach((t) => container.appendChild(buildEntryCard(t, { showDate: true })));
}

function renderGroupedEntryList(container, transactions) {
  container.innerHTML = '';
  const sorted = sortTransactionsDesc(transactions);
  let lastDate = null;
  sorted.forEach((t) => {
    if (t.date !== lastDate) {
      const divider = document.createElement('p');
      divider.className = 'entry-date-divider';
      divider.textContent = dateGroupLabel(t.date);
      container.appendChild(divider);
      lastDate = t.date;
    }
    container.appendChild(buildEntryCard(t, { showDate: false }));
  });
}

// ---------------------------------------------------------------------------
// Dashboard
// ---------------------------------------------------------------------------

function animateHeroBalance(target) {
  const el = document.getElementById('heroBalance');
  const duration = 550;
  const start = performance.now();
  function tick(now) {
    const progress = Math.min((now - start) / duration, 1);
    const eased = 1 - Math.pow(1 - progress, 3);
    el.textContent = formatMoney(target * eased);
    if (progress < 1) requestAnimationFrame(tick);
    else el.textContent = formatMoney(target);
  }
  requestAnimationFrame(tick);
}

function renderDashboard() {
  const totals = computeTotals(state.transactions);
  renderIncomingTransfers();
  renderReimbursements();
  renderFloatSummary(totals.balance);

  if (!heroAnimated) {
    animateHeroBalance(totals.balance);
    heroAnimated = true;
  } else {
    document.getElementById('heroBalance').textContent = formatMoney(totals.balance);
  }

  function renderFloatSummary(balance) {
    const container = document.getElementById('floatSummary');
    if (!container) return;
    if (state.accountFloatLimit === null) {
      container.classList.add('hidden');
      container.replaceChildren();
      return;
    }
    const remaining = Math.max(0, state.accountFloatLimit - balance);
    container.classList.remove('hidden');
    container.replaceChildren();
    const title = document.createElement('strong');
    title.textContent = 'Your cash float';
    const detail = document.createElement('p');
    detail.textContent = `Limit ${formatMoney(state.accountFloatLimit)} · ${formatMoney(remaining)} remaining`;
    container.append(title, detail);
  }

  const count = state.transactions.length;
  document.getElementById('heroMeta').textContent = count === 0 ? 'No entries yet' : `${count} ${count === 1 ? 'entry' : 'entries'} recorded`;

  document.getElementById('statReceived').textContent = formatMoney(totals.received);
  document.getElementById('statExpenses').textContent = formatMoney(totals.expenses);
  document.getElementById('statTransferred').textContent = formatMoney(totals.transferred);

  const recent = sortTransactionsDesc(state.transactions).slice(0, 5);
  const recentList = document.getElementById('recentList');
  const empty = document.getElementById('dashboardEmpty');

  if (state.transactions.length === 0) {
    recentList.classList.add('hidden');
    empty.classList.remove('hidden');
  } else {
    empty.classList.add('hidden');
    recentList.classList.remove('hidden');
    renderFlatEntryList(recentList, recent);
  }
  const unconfirmed = unconfirmedTotal(state.transactions);
  if (unconfirmed > 0) document.getElementById('heroMeta').textContent += ` · ${formatMoney(unconfirmed)} unconfirmed`;
}

function renderReimbursements() {
  const list = document.getElementById('reimbursementList');
  if (!list) return;
  list.replaceChildren();
  if (!state.reimbursements.length) {
    const empty = document.createElement('p');
    empty.className = 'empty-sub';
    empty.textContent = 'No reimbursement claims yet.';
    list.appendChild(empty);
    return;
  }
  const labels = {
    queued: 'Waiting to sync', submitted: 'Waiting for admin', approved: 'Approved · payment not recorded',
    rejected: 'Rejected', paid: 'Paid', cancelled: 'Cancelled', cancelling: 'Cancelling…'
  };
  state.reimbursements.slice().sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || ''))).forEach((claim) => {
    const card = document.createElement('article');
    card.className = 'claim-card';
    const heading = document.createElement('div');
    heading.className = 'claim-heading';
    const title = document.createElement('strong');
    title.textContent = `${claim.category} · ${formatMoney(claim.amount)}`;
    const status = document.createElement('span');
    status.className = `claim-status claim-status-${claim.status}`;
    status.textContent = labels[claim.status] || claim.status;
    heading.append(title, status);
    const details = document.createElement('p');
    details.textContent = `${formatDate(claim.expenseDate)} · ${claim.description}`;
    card.append(heading, details);
    if (claim.decisionReason) {
      const reason = document.createElement('p');
      reason.className = 'claim-detail';
      reason.textContent = `Admin's reason: ${claim.decisionReason}`;
      card.appendChild(reason);
    }
    if (claim.paymentReference) {
      const payment = document.createElement('p');
      payment.className = 'claim-detail';
      payment.textContent = `Payment reference: ${claim.paymentReference}`;
      card.appendChild(payment);
    }
    (claim.attachments || []).forEach((attachment, index) => {
      if (attachment.archived) {
        const archived = document.createElement('p');
        archived.className = 'claim-detail';
        archived.textContent = `Receipt ${index + 1} was saved in the monthly archive.`;
        card.appendChild(archived);
        return;
      }
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'linkbtn claim-receipt';
      button.textContent = `View receipt ${index + 1}`;
      button.onclick = async () => {
        const popup = window.open('about:blank', '_blank');
        if (!popup) {
          showToast('Allow pop-ups to open this receipt.');
          return;
        }
        try {
          const url = await Cloud.imageUrl(attachment);
          if (!url) throw new Error('Receipt is not available.');
          popup.opener = null;
          popup.location.href = url;
        } catch (error) {
          popup.close();
          showToast(error.message || 'Could not open receipt');
        }
      };
      card.appendChild(button);
    });
    if (['queued', 'submitted'].includes(claim.status)) {
      const cancel = document.createElement('button');
      cancel.type = 'button';
      cancel.className = 'btn btn-secondary btn-small claim-cancel';
      cancel.textContent = 'Cancel claim';
      cancel.onclick = async () => {
        if (!window.confirm('Cancel this reimbursement claim?')) return;
        claim.status = 'cancelling';
        await dbPut('reimbursements', claim);
        await Cloud.queueClaimDelete(claim);
        renderReimbursements();
      };
      card.appendChild(cancel);
    }
    list.appendChild(card);
  });
}

function renderClaimAttachments() {
  const container = document.getElementById('claimReceiptPreview');
  container.replaceChildren();
  state.pendingClaimAttachments.forEach((attachment, index) => {
    const card = document.createElement('div');
    card.className = 'receipt-preview-card';
    const name = document.createElement('p');
    name.className = 'receipt-preview-name';
    name.textContent = attachment.name;
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'receipt-remove';
    remove.dataset.claimAttachmentIndex = String(index);
    remove.setAttribute('aria-label', `Remove ${attachment.name}`);
    remove.textContent = '\u00d7';
    card.append(name, remove);
    container.appendChild(card);
  });
}

async function handleClaimReceiptInput(event) {
  const files = Array.from(event.target.files || []);
  event.target.value = '';
  if (!files.length) return;
  const message = document.getElementById('claimFormMessage');
  try {
    const attachments = await Promise.all(files.map(makeAttachments));
    state.pendingClaimAttachments.push(...attachments.flat());
    renderClaimAttachments();
    message.textContent = '';
  } catch (error) {
    message.textContent = error.message || 'Could not add this receipt.';
    message.classList.add('bad');
  }
}

async function submitReimbursementClaim(event) {
  event.preventDefault();
  const status = Cloud.getStatus();
  const message = document.getElementById('claimFormMessage');
  if (!Cloud.enabled || !status.signedIn || !status.approved) {
    message.textContent = 'Sign in with an approved app account and sync once before submitting a claim. You can then submit while offline.';
    message.classList.add('bad');
    return;
  }
  const amount = Number(document.getElementById('claimAmount').value);
  const expenseDate = document.getElementById('claimDate').value;
  if (!Number.isFinite(amount) || amount <= 0 || !expenseDate || expenseDate > todayISO()) {
    message.textContent = 'Enter a positive amount and an expense date that is not in the future.';
    message.classList.add('bad');
    return;
  }
  const claim = {
    uid: Cloud.newUid(), amount, expenseDate,
    category: document.getElementById('claimCategory').value,
    description: document.getElementById('claimDescription').value.trim(),
    attachments: state.pendingClaimAttachments, status: 'queued',
    createdAt: new Date().toISOString()
  };
  if (!claim.category || !claim.description) {
    message.textContent = 'Choose a category and describe the expense.';
    message.classList.add('bad');
    return;
  }
  const submitButton = event.submitter || document.querySelector('#claimForm button[type="submit"]');
  submitButton.disabled = true;
  message.textContent = 'Saving claim…';
  message.classList.remove('bad');
  try {
    claim.id = await dbPut('reimbursements', claim);
    state.reimbursements.push(claim);
    await Cloud.queueClaim(claim);
    state.pendingClaimAttachments = [];
    document.getElementById('claimForm').reset();
    document.getElementById('claimForm').classList.add('hidden');
    renderClaimAttachments();
    renderReimbursements();
    showToast('Claim saved. It will sync when connected.');
  } catch (error) {
    message.textContent = `Could not save claim: ${error.message || error}`;
    message.classList.add('bad');
  } finally { submitButton.disabled = false; }
}

function renderIncomingTransfers() {
  const container = document.getElementById('incomingTransfers');
  if (!container) return;
  container.replaceChildren();
  if (state.incomingTransfersError) {
    container.classList.remove('hidden');
    const message = document.createElement('p');
    message.textContent = state.incomingTransfersError;
    container.appendChild(message);
    return;
  }
  if (!state.incomingTransfers.length) {
    container.classList.add('hidden');
    return;
  }
  container.classList.remove('hidden');
  state.incomingTransfers.forEach((request) => {
    const details = request.details || {};
    const card = document.createElement('article');
    card.className = 'incoming-transfer-card';
    const title = document.createElement('h2');
    title.textContent = `Transfer from ${details.recorded_by || 'team member'}`;
    const amount = document.createElement('p');
    amount.className = 'incoming-transfer-amount';
    amount.textContent = formatMoney(Number(details.amount || 0));
    const meta = document.createElement('p');
    meta.textContent = [details.txn_date, details.notes].filter(Boolean).join(' · ');
    const actions = document.createElement('div');
    actions.className = 'incoming-transfer-actions';
    const accept = document.createElement('button');
    accept.type = 'button';
    accept.className = 'btn btn-primary';
    accept.textContent = 'Confirm received';
    const decline = document.createElement('button');
    decline.type = 'button';
    decline.className = 'btn btn-secondary';
    decline.textContent = 'Decline';
    const result = document.createElement('p');
    result.className = 'entry-approval-status';
    const decide = async (approved) => {
      accept.disabled = true;
      decline.disabled = true;
      result.textContent = approved ? 'Saving confirmation…' : 'Declining transfer…';
      try {
        await Cloud.decideCashTransfer(request.id, approved);
        await Cloud.syncNow();
        await cloudHost.reloadTransfers();
        showToast(approved ? 'Transfer confirmed' : 'Transfer declined');
      } catch (error) {
        result.textContent = `Could not update transfer: ${error.message || error}`;
        accept.disabled = false;
        decline.disabled = false;
      }
    };
    accept.addEventListener('click', () => decide(true));
    decline.addEventListener('click', () => {
      if (window.confirm('Decline this transfer? The sender will be told that it was not received.')) decide(false);
    });
    actions.append(accept, decline);
    card.append(title, amount, meta, actions, result);
    container.appendChild(card);
  });
}

// ---------------------------------------------------------------------------
// History
// ---------------------------------------------------------------------------

function renderHistory() {
  let list = state.transactions;
  const f = state.historyFilter;
  if (f.type !== 'all') list = list.filter((t) => t.type === f.type);
  if (f.from) list = list.filter((t) => t.date >= f.from);
  if (f.to) list = list.filter((t) => t.date <= f.to);
  if (window.historyMatch) list = list.filter(window.historyMatch);

  const container = document.getElementById('historyList');
  const empty = document.getElementById('historyEmpty');

  if (list.length === 0) {
    container.innerHTML = '';
    empty.classList.remove('hidden');
  } else {
    empty.classList.add('hidden');
    renderGroupedEntryList(container, list);
  }
}

// ---------------------------------------------------------------------------
// Employees
// ---------------------------------------------------------------------------

function renderEmployees() {
  const container = document.getElementById('employeeList');
  container.innerHTML = '';

  // Staff see only team members who are registered app users (linked to an approved
  // account); admins still see everyone so they can add people and link them.
  const cloudStatus = Cloud.enabled ? Cloud.getStatus() : null;
  const staffView = !!(cloudStatus && cloudStatus.signedIn && !cloudStatus.isAdmin);
  const visible = staffView ? state.employees.filter((emp) => emp.registered) : state.employees;

  if (visible.length === 0) {
    document.getElementById('employeesEmpty').classList.remove('hidden');
    return;
  }
  document.getElementById('employeesEmpty').classList.add('hidden');

  visible.forEach((emp) => {
    const total = state.transactions
      .filter((t) => t.type === 'transfer' && t.employeeId === emp.id && !['rejected', 'cancelled'].includes(t.transferStatus))
      .reduce((sum, t) => sum + t.amount, 0);

    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'employee-card';

    const avatar = document.createElement('div');
    avatar.className = 'employee-avatar';
    avatar.textContent = initials(emp.name);

    const body = document.createElement('div');
    body.className = 'employee-body';
    const name = document.createElement('p');
    name.className = 'employee-name';
    name.textContent = emp.name;
    body.appendChild(name);
    if (emp.role) {
      const role = document.createElement('p');
      role.className = 'employee-role';
      role.textContent = emp.role;
      body.appendChild(role);
    }

    const totalEl = document.createElement('div');
    totalEl.className = 'employee-total';
    totalEl.textContent = total > 0 ? formatMoney(total) + ' transferred' : 'No transfers yet';

    card.append(avatar, body, totalEl);
    card.addEventListener('click', () => openEmployeeModal(emp.id));
    container.appendChild(card);
  });
}

function populateEmployeeSelects() {
  const hasEmployees = state.employees.length > 0;
  ['txnEmployee', 'txnSourceEmployee'].forEach((id) => {
    const sel = document.getElementById(id);
    const current = sel.value;
    sel.innerHTML = '<option value="">Select employee\u2026</option>';
    state.employees.forEach((emp) => {
      const opt = document.createElement('option');
      opt.value = emp.id;
      opt.textContent = emp.name;
      sel.appendChild(opt);
    });
    sel.value = current;
  });
  document.getElementById('noEmployeeHint').classList.toggle('hidden', hasEmployees);
  document.getElementById('noEmployeeHintSource').classList.toggle('hidden', hasEmployees);
}

function populateCategorySelect(selectedValue) {
  const sel = document.getElementById('txnCategory');
  const selected = selectedValue !== undefined ? selectedValue : sel.value;
  sel.innerHTML = '';
  activeCategoryNames().forEach((category) => {
    const opt = document.createElement('option');
    opt.value = category;
    opt.textContent = category;
    sel.appendChild(opt);
  });
  // Retain the category of a historical entry even after it has been removed
  // from the list of choices for new expenses.
  if (selected && !activeCategoryNames().includes(selected)) {
    const opt = document.createElement('option');
    opt.value = selected;
    opt.textContent = `${selected} (archived)`;
    sel.appendChild(opt);
  }
  if (selected) sel.value = selected;
  return sel.value;
}

function populateSubcategories(category, selectedValue) {
  const sel = document.getElementById('txnSubcategory');
  const preserve = selectedValue !== undefined ? selectedValue : sel.value;
  sel.innerHTML = '';
  subcategoriesForCategory(category).forEach((s) => {
    const opt = document.createElement('option');
    opt.value = s;
    opt.textContent = s;
    sel.appendChild(opt);
  });
  if (preserve && !subcategoriesForCategory(category).includes(preserve)) {
    const opt = document.createElement('option');
    opt.value = preserve;
    opt.textContent = `${preserve} (archived)`;
    sel.appendChild(opt);
  }
  if (preserve) sel.value = preserve;
}

// ---------------------------------------------------------------------------
// Reports
// ---------------------------------------------------------------------------

function renderReports() {
  const range = getReportRange();
  const list = filterByRange(state.transactions, range);
  const totals = computeTotals(list);

  document.getElementById('rpReceived').textContent = formatMoney(totals.received);
  document.getElementById('rpExpenses').textContent = formatMoney(totals.expenses);
  document.getElementById('rpTransferred').textContent = formatMoney(totals.transferred);
  document.getElementById('rpBalance').textContent = formatMoney(totals.balance);
  document.getElementById('rpCount').textContent = `${list.length} ${list.length === 1 ? 'entry' : 'entries'} in this period`;
}

// ---------------------------------------------------------------------------
// Profile
// ---------------------------------------------------------------------------

function renderProfile() {
  const p = state.profile;
  if (!p) return;
  document.getElementById('profileName').value = p.fullName || '';
  document.getElementById('profileDesignation').value = p.designation || '';
  document.getElementById('profileBranch').value = p.branch || '';
  document.getElementById('profileContact').value = p.contact || '';
  document.getElementById('appearanceSelect').value = state.appearance;
  renderCategoryList();
}

function renderCategoryList() {
  const container = document.getElementById('categoryList');
  container.innerHTML = '';
  if (!state.categories.length) {
    const empty = document.createElement('p');
    empty.className = 'category-empty';
    empty.textContent = 'Add a category before recording a new expense.';
    container.appendChild(empty);
    return;
  }

  state.categories.forEach((category) => {
    const card = document.createElement('div');
    card.className = 'category-card';
    const head = document.createElement('div');
    head.className = 'category-card-head';
    const name = document.createElement('span');
    name.className = 'category-card-name';
    name.textContent = category.name;
    const edit = document.createElement('button');
    edit.type = 'button'; edit.className = 'category-action'; edit.dataset.categoryAction = 'edit-category'; edit.dataset.category = category.name; edit.textContent = 'Edit';
    const remove = document.createElement('button');
    remove.type = 'button'; remove.className = 'category-action category-action-danger'; remove.dataset.categoryAction = 'delete-category'; remove.dataset.category = category.name; remove.textContent = 'Delete';
    head.append(name, edit, remove);
    card.appendChild(head);

    const subs = document.createElement('div');
    subs.className = 'subcategory-list';
    category.subcategories.forEach((subcategory) => {
      const chip = document.createElement('span');
      chip.className = 'subcategory-chip';
      chip.append(document.createTextNode(subcategory));
      const editSub = document.createElement('button');
      editSub.type = 'button'; editSub.dataset.categoryAction = 'edit-subcategory'; editSub.dataset.category = category.name; editSub.dataset.subcategory = subcategory; editSub.setAttribute('aria-label', `Edit ${subcategory}`); editSub.textContent = '✎';
      const deleteSub = document.createElement('button');
      deleteSub.type = 'button'; deleteSub.dataset.categoryAction = 'delete-subcategory'; deleteSub.dataset.category = category.name; deleteSub.dataset.subcategory = subcategory; deleteSub.setAttribute('aria-label', `Delete ${subcategory}`); deleteSub.textContent = '×';
      chip.append(editSub, deleteSub);
      subs.appendChild(chip);
    });
    card.appendChild(subs);
    const addSub = document.createElement('button');
    addSub.type = 'button'; addSub.className = 'btn btn-secondary btn-small category-add-sub'; addSub.dataset.categoryAction = 'add-subcategory'; addSub.dataset.category = category.name; addSub.textContent = 'Add subcategory';
    card.appendChild(addSub);
    container.appendChild(card);
  });
}

function populateCategoryParentSelect(selectedCategory) {
  const select = document.getElementById('categoryParent');
  select.innerHTML = '';
  state.categories.forEach((category) => {
    const option = document.createElement('option');
    option.value = category.name;
    option.textContent = category.name;
    select.appendChild(option);
  });
  select.value = selectedCategory || state.categories[0]?.name || '';
}

function openCategoryModal(mode, categoryName, subcategoryName) {
  state.editingCategoryName = mode === 'edit-category' ? categoryName : null;
  state.editingSubcategoryName = mode === 'edit-subcategory' ? subcategoryName : null;
  const isCategory = mode === 'add-category' || mode === 'edit-category';
  const isEditing = mode === 'edit-category' || mode === 'edit-subcategory';
  const form = document.getElementById('categoryForm');
  form.reset();
  document.getElementById('categoryNameField').classList.toggle('hidden', !isCategory);
  document.getElementById('categoryParentField').classList.toggle('hidden', isCategory);
  document.getElementById('subcategoryNameField').classList.toggle('hidden', mode === 'edit-category');
  document.getElementById('categoryName').required = isCategory;
  document.getElementById('subcategoryName').required = mode !== 'edit-category';
  document.getElementById('categoryParent').disabled = mode === 'edit-subcategory';
  document.getElementById('btnDeleteCategoryItem').classList.toggle('hidden', !isEditing);

  if (mode === 'add-category') {
    document.getElementById('categoryModalTitle').textContent = 'Add category';
    document.querySelector('#subcategoryNameField label').textContent = 'First subcategory';
  } else if (mode === 'edit-category') {
    document.getElementById('categoryModalTitle').textContent = 'Edit category';
    document.getElementById('categoryName').value = categoryName;
  } else {
    const adding = mode === 'add-subcategory';
    document.getElementById('categoryModalTitle').textContent = adding ? 'Add subcategory' : 'Edit subcategory';
    document.querySelector('#subcategoryNameField label').textContent = 'Subcategory name';
    populateCategoryParentSelect(categoryName);
    if (!adding) document.getElementById('subcategoryName').value = subcategoryName;
  }
  showSheet('modalCategory');
}

async function persistCategoryChanges(updatedTransactions) {
  await Promise.all([saveCategories(), ...updatedTransactions.map((transaction) => dbPut('transactions', transaction))]);
  updatedTransactions.forEach((transaction) => Cloud.queueTxn(transaction));
}

function categoryNameInUse(name, exceptName) {
  return state.categories.some((category) => category.name !== exceptName && category.name.toLocaleLowerCase() === name.toLocaleLowerCase());
}

async function handleCategorySubmit(e) {
  e.preventDefault();
  const editingCategory = state.editingCategoryName;
  const editingSubcategory = state.editingSubcategoryName;
  const categoryName = document.getElementById('categoryName').value.trim();
  const parentName = document.getElementById('categoryParent').value;
  const subcategoryName = document.getElementById('subcategoryName').value.trim();

  try {
    if (editingCategory) {
      if (categoryName.length < 2) throw new Error('Enter a category name');
      if (categoryNameInUse(categoryName, editingCategory)) throw new Error('A category with this name already exists');
      const category = state.categories.find((item) => item.name === editingCategory);
      category.name = categoryName;
      const updatedTransactions = state.transactions.filter((transaction) => transaction.type === 'expense' && transaction.category === editingCategory);
      updatedTransactions.forEach((transaction) => { transaction.category = categoryName; });
      await persistCategoryChanges(updatedTransactions);
      showToast('Category updated');
    } else if (editingSubcategory) {
      const category = state.categories.find((item) => item.name === parentName);
      if (!category || subcategoryName.length < 2) throw new Error('Enter a subcategory name');
      if (category.subcategories.some((name) => name !== editingSubcategory && name.toLocaleLowerCase() === subcategoryName.toLocaleLowerCase())) throw new Error('This subcategory already exists');
      const index = category.subcategories.indexOf(editingSubcategory);
      category.subcategories[index] = subcategoryName;
      const updatedTransactions = state.transactions.filter((transaction) => transaction.type === 'expense' && transaction.category === parentName && transaction.subcategory === editingSubcategory);
      updatedTransactions.forEach((transaction) => { transaction.subcategory = subcategoryName; });
      await persistCategoryChanges(updatedTransactions);
      showToast('Subcategory updated');
    } else if (document.getElementById('categoryNameField').classList.contains('hidden')) {
      const category = state.categories.find((item) => item.name === parentName);
      if (!category || subcategoryName.length < 2) throw new Error('Enter a subcategory name');
      if (category.subcategories.some((name) => name.toLocaleLowerCase() === subcategoryName.toLocaleLowerCase())) throw new Error('This subcategory already exists');
      category.subcategories.push(subcategoryName);
      await saveCategories();
      showToast('Subcategory added');
    } else {
      if (categoryName.length < 2 || subcategoryName.length < 2) throw new Error('Enter a category and first subcategory');
      if (categoryNameInUse(categoryName)) throw new Error('A category with this name already exists');
      state.categories.push({ name: categoryName, subcategories: [subcategoryName] });
      await saveCategories();
      showToast('Category added');
    }
    hideSheet('modalCategory');
    renderCategoryList();
  } catch (err) {
    showToast(err.message || 'Could not save category');
  }
}

function handleDeleteCategoryItem() {
  const categoryName = state.editingCategoryName || document.getElementById('categoryParent').value;
  const subcategoryName = state.editingSubcategoryName;
  if (subcategoryName) {
    const category = state.categories.find((item) => item.name === categoryName);
    if (!category || category.subcategories.length <= 1) {
      showToast('Keep at least one subcategory in each category');
      return;
    }
    const underlyingSheet = document.getElementById('modalCategory').classList.contains('hidden') ? null : 'modalCategory';
    openConfirmOverSheet(underlyingSheet, 'Delete this subcategory?', 'It will no longer be available for new expenses. Existing entries will be kept unchanged.', async () => {
      category.subcategories = category.subcategories.filter((name) => name !== subcategoryName);
      await saveCategories();
      renderCategoryList();
      showToast('Subcategory deleted');
    });
    return;
  }
  if (state.categories.length <= 1) {
    showToast('Keep at least one expense category');
    return;
  }
  const underlyingSheet = document.getElementById('modalCategory').classList.contains('hidden') ? null : 'modalCategory';
  openConfirmOverSheet(underlyingSheet, 'Delete this category?', 'It will no longer be available for new expenses. Existing entries will be kept unchanged.', async () => {
    state.categories = state.categories.filter((category) => category.name !== categoryName);
    await saveCategories();
    renderCategoryList();
    showToast('Category deleted');
  });
}

function handleCategoryListClick(e) {
  const button = e.target.closest('[data-category-action]');
  if (!button) return;
  const { categoryAction, category, subcategory } = button.dataset;
  if (categoryAction === 'edit-category') openCategoryModal('edit-category', category);
  if (categoryAction === 'delete-category') {
    state.editingCategoryName = category;
    state.editingSubcategoryName = null;
    handleDeleteCategoryItem();
  }
  if (categoryAction === 'add-subcategory') openCategoryModal('add-subcategory', category);
  if (categoryAction === 'edit-subcategory') openCategoryModal('edit-subcategory', category, subcategory);
  if (categoryAction === 'delete-subcategory') {
    state.editingCategoryName = category;
    state.editingSubcategoryName = subcategory;
    handleDeleteCategoryItem();
  }
}

// ---------------------------------------------------------------------------
// Sheet / modal system
// ---------------------------------------------------------------------------

const SHEET_IDS = ['modalTransaction', 'modalEmployee', 'modalCategory', 'modalConfirm'];

function lockBodyScroll() { document.body.style.overflow = 'hidden'; }
function unlockBodyScroll() { document.body.style.overflow = ''; }

function showSheet(id) {
  document.getElementById('modalOverlay').classList.remove('hidden');
  document.getElementById(id).classList.remove('hidden');
  lockBodyScroll();
}

function hideSheet(id) {
  document.getElementById(id).classList.add('hidden');
  document.getElementById('modalOverlay').classList.add('hidden');
  unlockBodyScroll();
}

function hideAllSheets() {
  SHEET_IDS.forEach((id) => document.getElementById(id).classList.add('hidden'));
  document.getElementById('modalOverlay').classList.add('hidden');
  unlockBodyScroll();
}

function openConfirmOverSheet(underlyingSheetId, title, message, onConfirm) {
  if (underlyingSheetId) {
    document.getElementById(underlyingSheetId).classList.add('hidden');
  }
  document.getElementById('confirmTitle').textContent = title;
  document.getElementById('confirmMessage').textContent = message;
  state.pendingConfirmAction = onConfirm;
  state.pendingConfirmRestoreSheet = underlyingSheetId || null;
  document.getElementById('modalOverlay').classList.remove('hidden');
  document.getElementById('modalConfirm').classList.remove('hidden');
  lockBodyScroll();
}

// ---------------------------------------------------------------------------
// Transaction modal
// ---------------------------------------------------------------------------

function setTxnType(type) {
  document.querySelectorAll('#txnTypeSegment .segment').forEach((s) => s.classList.toggle('segment-active', s.dataset.type === type));

  const showSource = type === 'received';
  const showCategory = type === 'expense';
  const showTransferEmployee = type === 'transfer';

  document.getElementById('txnSourceField').classList.toggle('hidden', !showSource);
  document.getElementById('txnCategoryField').classList.toggle('hidden', !showCategory);
  document.getElementById('txnSubcategoryField').classList.toggle('hidden', !showCategory);
  document.getElementById('txnEmployeeField').classList.toggle('hidden', !showTransferEmployee);
  document.querySelector('.optional-details').classList.toggle('hidden', !showCategory);
  const receiptRequired = showCategory && !!state.companyPolicies.receiptRequired;
  document.getElementById('txnReceipt').required = receiptRequired && state.pendingAttachments.length === 0;
  document.getElementById('txnReceiptLabel').textContent = receiptRequired ? 'Bills and receipts (required)' : 'Bills and receipts (optional)';

  document.getElementById('txnCategory').required = showCategory;
  document.getElementById('txnSubcategory').required = showCategory;
  document.getElementById('txnEmployee').required = showTransferEmployee;
  document.getElementById('txnVendor').required = showCategory;
  document.getElementById('txnInvoice').required = showCategory;

  if (showCategory) {
    const category = populateCategorySelect();
    populateSubcategories(category);
  }

  if (showSource) {
    const isEmployee = document.getElementById('txnSource').value === 'employee';
    document.getElementById('txnSourceEmployeeField').classList.toggle('hidden', !isEmployee);
    document.getElementById('txnSourceEmployee').required = isEmployee;
  } else {
    document.getElementById('txnSourceEmployeeField').classList.add('hidden');
    document.getElementById('txnSourceEmployee').required = false;
  }
}

function getActiveTxnType() {
  const active = document.querySelector('#txnTypeSegment .segment-active');
  return active ? active.dataset.type : 'received';
}

function populateVendorSelect(selectedId, legacyVendor, legacyTrn) {
  const select = document.getElementById('txnVendor');
  select.replaceChildren(new Option('Select a managed vendor', ''));
  state.vendors.forEach((vendor) => {
    const option = new Option(vendor.name, vendor.id);
    select.add(option);
  });
  if (selectedId && !state.vendors.some((vendor) => vendor.id === selectedId)) {
    select.add(new Option(`${legacyVendor || 'Previously used vendor'} (inactive)`, selectedId));
  }
  select.value = selectedId || '';
  const selected = state.vendors.find((vendor) => vendor.id === select.value);
  document.getElementById('txnTrn').value = selected ? selected.vendorTrn : (legacyTrn || '');
}

function renderVendorRequestHistory() {
  const list = document.getElementById('vendorRequestHistory');
  const draft = state.pendingVendorExpenseDraft;
  const request = draft && state.vendorRequests.find((item) => String(item.id) === String(draft.requestId));
  const status = document.getElementById('vendorRequestStatus');
  list.replaceChildren();

  if (!state.vendorRequests.length) {
    status.textContent = draft ? 'Expense saved on this device while the vendor request is pending.' : '';
    return;
  }

  state.vendorRequests.slice(0, 5).forEach((item) => {
    const row = document.createElement('p');
    row.className = 'field-hint';
    const outcome = item.status === 'approved'
      ? (item.decisionAction === 'approve_modified' ? `Approved with changes: ${item.approvedName}` : `Approved: ${item.approvedName || item.requestedName}`)
      : item.status === 'rejected' ? `Rejected${item.decisionReason ? `: ${item.decisionReason}` : ''}` : 'Waiting for admin approval';
    row.textContent = `${item.requestedName} — ${outcome}`;
    list.appendChild(row);
  });

  if (request && request.status === 'approved') {
    const vendorSelected = document.getElementById('txnVendor').value === request.approvedVendorId;
    status.textContent = vendorSelected
      ? `“${request.approvedName || request.requestedName}” is approved and selected. Review your saved expense, then submit it.`
      : `“${request.approvedName || request.requestedName}” is approved. Refresh vendors, then resume your saved expense.`;
  } else if (request && request.status === 'rejected') {
    status.textContent = `Vendor request rejected${request.decisionReason ? `: ${request.decisionReason}` : ''}. Your expense draft is saved; request a corrected vendor or choose an existing one.`;
  } else if (draft) {
    status.textContent = 'Your expense draft is saved on this device while the vendor request is pending.';
  } else {
    status.textContent = '';
  }
}

function collectVendorExpenseDraft() {
  return {
    amount: document.getElementById('txnAmount').value,
    date: document.getElementById('txnDate').value,
    notes: document.getElementById('txnNotes').value,
    category: document.getElementById('txnCategory').value,
    subcategory: document.getElementById('txnSubcategory').value,
    vendorId: document.getElementById('txnVendor').value,
    invoiceNumber: document.getElementById('txnInvoice').value,
    vatAmount: document.getElementById('txnVat').value,
    attachments: state.pendingAttachments.slice(),
    requestId: state.pendingVendorExpenseDraft && state.pendingVendorExpenseDraft.requestId
  };
}

async function saveVendorExpenseDraft(requestId) {
  const draft = collectVendorExpenseDraft();
  if (requestId !== undefined) draft.requestId = requestId;
  state.pendingVendorExpenseDraft = draft;
  await dbPut('settings', { id: 'pendingVendorExpenseDraft', value: draft });
  renderVendorRequestHistory();
}

let vendorDraftSaveTimer = null;
function scheduleVendorExpenseDraftSave() {
  if (!state.pendingVendorExpenseDraft || state.editingTxnId || getActiveTxnType() !== 'expense') return;
  clearTimeout(vendorDraftSaveTimer);
  vendorDraftSaveTimer = setTimeout(() => {
    saveVendorExpenseDraft().catch((error) => showToast(`Could not save expense draft: ${error.message || error}`));
  }, 600);
}

function restoreVendorExpenseDraft() {
  const draft = state.pendingVendorExpenseDraft;
  if (!draft) return;
  document.getElementById('txnAmount').value = draft.amount || '';
  document.getElementById('txnDate').value = draft.date || todayISO();
  document.getElementById('txnNotes').value = draft.notes || '';
  populateCategorySelect(draft.category || '');
  populateSubcategories(draft.category || '', draft.subcategory || '');
  document.getElementById('txnInvoice').value = draft.invoiceNumber || '';
  document.getElementById('txnVat').value = draft.vatAmount || '';
  state.pendingAttachments = Array.isArray(draft.attachments) ? draft.attachments.slice() : [];
  const request = state.vendorRequests.find((item) => String(item.id) === String(draft.requestId));
  const selectedVendorId = request && request.status === 'approved' ? request.approvedVendorId : draft.vendorId;
  populateVendorSelect(selectedVendorId || '');
  renderPendingAttachments();
  renderVendorRequestHistory();
}

async function submitVendorRequest() {
  const name = document.getElementById('vendorRequestName').value.trim();
  const vendorTrn = document.getElementById('vendorRequestTrn').value.trim();
  const status = document.getElementById('vendorRequestStatus');
  const button = document.getElementById('btnSubmitVendorRequest');
  const cloudStatus = Cloud.getStatus();
  if (!Cloud.enabled || !cloudStatus.signedIn || !cloudStatus.approved || cloudStatus.isAdmin) {
    status.textContent = 'Sign in with an approved staff account to request a vendor.';
    status.classList.add('bad');
    return;
  }
  const notVat = document.getElementById('vendorRequestNotVat').checked;
  if (!name || (!vendorTrn && !notVat)) {
    status.textContent = 'Enter both the vendor name and TRN.';
    status.classList.add('bad');
    return;
  }
  button.disabled = true;
  status.textContent = 'Submitting vendor request…';
  status.classList.remove('bad');
  let submittedRequestId = null;
  try {
    await saveVendorExpenseDraft();
    submittedRequestId = await Cloud.requestVendor(name, notVat ? '' : vendorTrn);
    if (submittedRequestId == null) throw new Error('The server did not return a vendor request ID.');
    const request = {
      id: submittedRequestId, requestedName: name, requestedTrn: vendorTrn, status: 'pending',
      decisionAction: null, decisionReason: null, approvedVendorId: null,
      approvedName: null, approvedTrn: null, createdAt: new Date().toISOString(), decidedAt: null
    };
    state.vendorRequests = [request, ...state.vendorRequests.filter((item) => String(item.id) !== String(submittedRequestId))].slice(0, 50);
    await dbPut('settings', { id: 'vendorRequests', requests: state.vendorRequests });
    state.pendingVendorExpenseDraft.requestId = submittedRequestId;
    await dbPut('settings', { id: 'pendingVendorExpenseDraft', value: state.pendingVendorExpenseDraft });
    document.getElementById('vendorRequestForm').classList.add('hidden');
    document.getElementById('vendorRequestName').value = '';
    document.getElementById('vendorRequestTrn').value = '';
    renderVendorRequestHistory();
    status.textContent = 'Vendor request sent. Your expense draft is saved on this device and will be available after approval.';
  } catch (error) {
    status.textContent = submittedRequestId == null
      ? `Could not submit vendor request: ${error.message || error}`
      : `Vendor request was submitted, but its status could not be saved on this device. Sync to recover it. Details: ${error.message || error}`;
    status.classList.add('bad');
  } finally {
    button.disabled = false;
  }
}

async function refreshVendorDirectory() {
  const button = document.getElementById('btnRefreshVendors');
  const status = document.getElementById('vendorRequestStatus');
  if (!Cloud.enabled || !Cloud.getStatus().signedIn) {
    status.textContent = 'Sign in before refreshing the vendor directory.';
    status.classList.add('bad');
    return;
  }
  button.disabled = true;
  status.textContent = 'Refreshing vendor approvals…';
  status.classList.remove('bad');
  try {
    if (state.pendingVendorExpenseDraft && !state.editingTxnId && getActiveTxnType() === 'expense') {
      clearTimeout(vendorDraftSaveTimer);
      await saveVendorExpenseDraft();
    }
    await Cloud.syncNow({ pullOnly: true });
    const syncStatus = Cloud.getStatus();
    if (syncStatus.phase !== 'synced') {
      throw new Error(syncStatus.message || 'Sync did not complete successfully.');
    }
    await loadStateFromDb();
    const draft = state.pendingVendorExpenseDraft;
    const request = draft && state.vendorRequests.find((item) => String(item.id) === String(draft.requestId));
    if (request && request.status === 'approved') {
      populateVendorSelect(request.approvedVendorId || '');
      document.getElementById('txnVendor').dispatchEvent(new Event('change'));
    }
    renderVendorRequestHistory();
  } catch (error) {
    status.textContent = `Could not refresh vendor approvals: ${error.message || error}`;
    status.classList.add('bad');
  } finally {
    button.disabled = false;
  }
}

function openTransactionModal(id) {
  // The recipient has confirmed this transfer, so the server will not accept a change to it.
  const opened = id ? state.transactions.find((x) => x.id === id) : null;
  if (Cloud.enabled && opened && opened.type === 'transfer' && opened.transferStatus === 'confirmed') {
    showToast('The recipient already confirmed this transfer. Ask an administrator to correct it.');
    return;
  }
  state.editingTxnId = id || null;
  document.getElementById('txnForm').reset();
  document.getElementById('btnToggleVendorRequest').classList.toggle('hidden', !!id);
  document.getElementById('vendorRequestForm').classList.add('hidden');
  document.getElementById('vendorRequestStatus').classList.toggle('hidden', !!id);
  document.getElementById('vendorRequestHistory').classList.toggle('hidden', !!id);
  document.getElementById('btnRefreshVendors').classList.toggle('hidden', !!id);
  document.getElementById('vendorRequestMore').classList.toggle('hidden', !!id);
  document.getElementById('vendorRequestMore').open = !id && !!state.pendingVendorExpenseDraft;
  ['txnInvoice', 'txnVat', 'txnTrn'].forEach((field) => { document.getElementById(field).value = ''; });
  populateVendorSelect();
  state.pendingAttachments = [];
  populateEmployeeSelects();
  populateCategorySelect();

  if (id) {
    const t = state.transactions.find((x) => x.id === id);
    if (t.source === 'company') { showToast('Company payments can only be changed by the administrator'); return; }
    document.getElementById('txnModalTitle').textContent = 'Edit entry';
    document.getElementById('btnDeleteTxn').classList.remove('hidden');
    document.getElementById('txnAmount').value = t.amount;
    document.getElementById('txnDate').value = t.date;
    document.getElementById('txnNotes').value = t.notes || '';
    const matchingVendor = state.vendors.find((vendor) => vendor.name.trim().toLowerCase() === String(t.vendor || '').trim().toLowerCase());
    populateVendorSelect(t.vendorId || (matchingVendor && matchingVendor.id), t.vendor, t.vendorTrn);
    document.getElementById('txnInvoice').value = t.invoiceNumber || '';
    document.getElementById('txnVat').value = t.vatAmount ?? '';
    state.pendingAttachments = transactionAttachments(t).slice();

    if (t.type === 'expense') {
      populateCategorySelect(t.category);
      populateSubcategories(t.category, t.subcategory);
    }
    if (t.type === 'transfer') {
      document.getElementById('txnEmployee').value = t.employeeId;
    }
    if (t.type === 'received') {
      document.getElementById('txnSource').value = t.source === 'employee' ? 'employee' : 'bank';
      if (t.source === 'employee') document.getElementById('txnSourceEmployee').value = t.sourceEmployeeId;
    }

    setTxnType(t.type);
  } else {
    document.getElementById('txnModalTitle').textContent = 'Add entry';
    document.getElementById('btnDeleteTxn').classList.add('hidden');
    document.getElementById('txnSource').value = 'bank';
    setTxnType('received');
    document.getElementById('txnDate').value = todayISO();
    if (state.pendingVendorExpenseDraft) {
      setTxnType('expense');
      restoreVendorExpenseDraft();
    }
  }

  renderVendorRequestHistory();
  renderPendingAttachments();
  WoflItems.open(id ? state.transactions.find((x) => x.id === id) : null);
  showSheet('modalTransaction');
}

async function handleTxnSubmit(e) {
  e.preventDefault();
  const type = getActiveTxnType();
  const amount = parseFloat(document.getElementById('txnAmount').value);
  if (!amount || amount <= 0) { showToast('Enter a valid amount'); return; }

  const date = document.getElementById('txnDate').value || todayISO();
  const notes = document.getElementById('txnNotes').value.trim();
  const existing = state.editingTxnId ? state.transactions.find((t) => t.id === state.editingTxnId) : null;

  const record = {
    type, amount, date, notes,
    attachments: state.pendingAttachments.slice(),
    recordedBy: state.profile.fullName,
    createdAt: new Date().toISOString()
  };

  if (type === 'expense') {
    record.category = document.getElementById('txnCategory').value;
    record.subcategory = document.getElementById('txnSubcategory').value;
    if (!record.category || !record.subcategory) { showToast('Add an expense category and subcategory in your Profile first'); return; }
    if (state.companyPolicies.receiptRequired && !record.attachments.length) {
      showToast('A receipt is required by your company policy');
      return;
    }
    const selectedVendor = state.vendors.find((vendor) => vendor.id === document.getElementById('txnVendor').value);
    const existingVendor = existing && existing.vendorId === document.getElementById('txnVendor').value
      ? { id: existing.vendorId, name: existing.vendor, vendorTrn: existing.vendorTrn } : null;
    const vendor = selectedVendor || existingVendor;
    if (!vendor) { showToast('Choose a vendor from the company directory'); return; }
    record.vendorId = vendor.id;
    record.vendor = vendor.name;
    record.vendorTrn = vendor.vendorTrn;
    record.invoiceNumber = document.getElementById('txnInvoice').value.trim();
    if (!record.invoiceNumber) { showToast('Enter the invoice number'); return; }
    const vatText = document.getElementById('txnVat').value;
    record.vatAmount = vatText === '' ? null : Number(vatText);
    if (record.vatAmount !== null && (!Number.isFinite(record.vatAmount) || record.vatAmount < 0)) {
      showToast('VAT amount must be zero or more');
      return;
    }
    record.lineItems = WoflItems.collect(record);
    if (!record.lineItems) return;
    const limits = state.companyPolicies.categoryMonthlyLimits || {};
    const month = date.slice(0, 7);
    const earlier = expenseShares(state.transactions.filter((item) => item.id !== state.editingTxnId && item.date.slice(0, 7) === month));
    const added = window.woflSplit(record);
    for (const name of new Set(added.map((share) => share.category))) {
      const limit = limits[name] == null || limits[name] === '' ? NaN : Number(limits[name]);
      const total = [...earlier, ...added].filter((share) => share.category === name).reduce((n, share) => n + share.amount, 0);
      if (limit >= 0 && total > limit + 0.001) { showToast(`${name} monthly limit is ${formatMoney(limit)}`); return; }
    }
    const duplicate = state.transactions.find((item) => item.id !== state.editingTxnId && item.type === 'expense'
      && item.date === date && item.category === record.category && Number(item.amount) === amount
      && item.vendorId === record.vendorId && item.invoiceNumber === record.invoiceNumber);
    if (duplicate && !window.confirm('A similar expense already exists for this date and category. Save this entry anyway?')) return;
  }
  if (type === 'transfer') {
    const empId = parseInt(document.getElementById('txnEmployee').value, 10);
    if (!empId) { showToast('Select an employee'); return; }
    const emp = state.employees.find((x) => x.id === empId);
    record.employeeId = empId;
    record.employeeName = emp ? emp.name : 'Unknown';
  }
  if (type === 'received') {
    record.source = document.getElementById('txnSource').value === 'employee' ? 'employee' : 'bank';
    if (record.source === 'employee') {
      const srcEmpId = parseInt(document.getElementById('txnSourceEmployee').value, 10);
      if (!srcEmpId) { showToast('Select which employee the cash came from'); return; }
      const emp = state.employees.find((x) => x.id === srcEmpId);
      record.sourceEmployeeId = srcEmpId;
      record.sourceEmployeeName = emp ? emp.name : 'Unknown';
    }
    if (state.accountFloatLimit !== null) {
      const existing = state.transactions.filter((item) => item.id !== state.editingTxnId);
      if (computeTotals(existing).balance + amount > state.accountFloatLimit) {
        showToast(`This receipt would exceed your assigned cash float limit of ${formatMoney(state.accountFloatLimit)}`);
        return;
      }
    }
  }

  if (record.employeeId) { const emp = state.employees.find((x) => x.id === record.employeeId); if (emp) record.employeeUid = emp.uid; }
  if (type === 'transfer' && record.employeeId) {
    const emp = state.employees.find((x) => x.id === record.employeeId);
    const before = state.editingTxnId && state.transactions.find((t) => t.id === state.editingTxnId);
    // An existing transfer keeps the ID it was sent with, unless it is being resent after a decline.
    if (before && before.employeeId === record.employeeId && before.employeeUid && before.transferStatus !== 'rejected') record.employeeUid = before.employeeUid;
    else if (emp && Cloud.enabled) {
      record.employeeUid = emp.companyUid || emp.uid;
      const warn = () => setTimeout(() => showToast(`${emp.name} has no linked app account, so they will not be asked to confirm this transfer.`), 2500);
      if (emp.company && !emp.registered) warn();
      else Cloud.hasAccountLink(record.employeeUid).then((linked) => { if (linked === false) warn(); }).catch(() => {});
    }
  }
  if (record.sourceEmployeeId) { const emp = state.employees.find((x) => x.id === record.sourceEmployeeId); if (emp) record.sourceEmployeeUid = (Cloud.enabled && emp.companyUid) || emp.uid; }

  if (state.editingTxnId) {
    record.id = state.editingTxnId;
    const existing = state.transactions.find((t) => t.id === state.editingTxnId);
    record.createdAt = existing ? existing.createdAt : record.createdAt;
    const retryDeclinedTransfer = type === 'transfer' && existing && existing.transferStatus === 'rejected';
    record.uid = retryDeclinedTransfer ? Cloud.newUid() : (existing && existing.uid) || Cloud.newUid();
    if (type === 'transfer' && Cloud.enabled) {
      record.transferStatus = existing && existing.transferStatus && !retryDeclinedTransfer
        ? existing.transferStatus : 'uploading';
      if (existing && existing.transferReason && !retryDeclinedTransfer) record.transferReason = existing.transferReason;
    }
    if (Cloud.enabled && !Cloud.getStatus().isAdmin) {
      record.approvalStatus = 'pending';
      record.approvalIsNew = !!(existing && existing.approvalIsNew);
      if (existing && existing.approvalSnapshot) record.approvalSnapshot = existing.approvalSnapshot;
      else if (existing) record.approvalSnapshot = { ...existing };
      delete record.approvalReason;
    }
    // Receipts the user removed from an already-uploaded entry must also leave the cloud.
    const removedPaths = ((existing && existing.attachments) || [])
      .filter((a) => a.path && !record.attachments.some((b) => b.id === a.id)).map((a) => a.path);
    await dbPut('transactions', record);
    const idx = state.transactions.findIndex((t) => t.id === state.editingTxnId);
    state.transactions[idx] = record;
    Cloud.queueTxn(record, { removedPaths });
    showToast('Entry updated');
  } else {
    record.uid = Cloud.newUid();
    if (type === 'transfer' && Cloud.enabled) record.transferStatus = 'uploading';
    if (type === 'expense' && Cloud.enabled && !Cloud.getStatus().isAdmin) {
      record.approvalStatus = 'pending';
      record.approvalIsNew = true;
    }
    const newId = await dbPut('transactions', record);
    record.id = newId;
    state.transactions.push(record);
    Cloud.queueTxn(record);
    showToast('Entry saved');
  }

  if (!state.editingTxnId && type === 'expense' && state.pendingVendorExpenseDraft) {
    await dbDelete('settings', 'pendingVendorExpenseDraft');
    state.pendingVendorExpenseDraft = null;
  }
  hideSheet('modalTransaction');
  renderCurrentView();
}

function handleDeleteTxn() {
  openConfirmOverSheet('modalTransaction', 'Delete this entry?', 'This will permanently remove this entry from your records.', async () => {
    const doomed = state.transactions.find((t) => t.id === state.editingTxnId);
    await dbDelete('transactions', state.editingTxnId);
    state.transactions = state.transactions.filter((t) => t.id !== state.editingTxnId);
    if (doomed && doomed.uid) Cloud.queueTxnDelete(doomed);
    renderCurrentView();
    showToast('Entry deleted');
  });
}

// ---------------------------------------------------------------------------
// Employee modal
// ---------------------------------------------------------------------------

function openEmployeeModal(id) {
  state.editingEmpId = id || null;
  document.getElementById('empForm').reset();

  if (id) {
    const emp = state.employees.find((e) => e.id === id);
    document.getElementById('empModalTitle').textContent = 'Edit employee';
    document.getElementById('btnDeleteEmp').classList.remove('hidden');
    document.getElementById('empName').value = emp.name;
    document.getElementById('empRole').value = emp.role || '';
  } else {
    document.getElementById('empModalTitle').textContent = 'Add employee';
    document.getElementById('btnDeleteEmp').classList.add('hidden');
  }

  showSheet('modalEmployee');
}

async function handleEmpSubmit(e) {
  e.preventDefault();
  const name = document.getElementById('empName').value.trim();
  if (!name) return;
  const role = document.getElementById('empRole').value.trim();

  if (state.editingEmpId) {
    const existing = state.employees.find((x) => x.id === state.editingEmpId);
    const record = { ...existing, id: state.editingEmpId, uid: (existing && existing.uid) || Cloud.newUid(), name, role, createdAt: existing ? existing.createdAt : new Date().toISOString() };
    await dbPut('employees', record);
    const idx = state.employees.findIndex((e) => e.id === state.editingEmpId);
    state.employees[idx] = record;
    Cloud.queueEmp(record);
    showToast('Employee updated');
  } else {
    const record = { uid: Cloud.newUid(), name, role, createdAt: new Date().toISOString() };
    const newId = await dbPut('employees', record);
    record.id = newId;
    state.employees.push(record);
    Cloud.queueEmp(record);
    showToast('Employee added');
  }

  hideSheet('modalEmployee');
  renderEmployees();
}

function handleDeleteEmp() {
  openConfirmOverSheet('modalEmployee', 'Delete this employee?', 'Past transfers to them stay in your history, but you won\u2019t be able to select them for new transfers.', async () => {
    const doomed = state.employees.find((e) => e.id === state.editingEmpId);
    await dbDelete('employees', state.editingEmpId);
    state.employees = state.employees.filter((e) => e.id !== state.editingEmpId);
    if (doomed && doomed.uid) Cloud.queueEmpDelete(doomed);
    renderEmployees();
    showToast('Employee deleted');
  });
}

// ---------------------------------------------------------------------------
// Setup + Profile forms
// ---------------------------------------------------------------------------

async function handleSetupSubmit(e) {
  e.preventDefault();
  const profile = {
    id: 'self',
    fullName: document.getElementById('setupName').value.trim(),
    designation: document.getElementById('setupDesignation').value.trim(),
    branch: document.getElementById('setupBranch').value.trim(),
    contact: document.getElementById('setupContact').value.trim(),
    setupAt: new Date().toISOString()
  };
  await dbPut('profile', profile);
  state.profile = profile;
  Cloud.queueSettings();
  requestPersistentStorage();
  showMainApp();
}

async function handleProfileSubmit(e) {
  e.preventDefault();
  const updated = {
    id: 'self',
    fullName: document.getElementById('profileName').value.trim(),
    designation: document.getElementById('profileDesignation').value.trim(),
    branch: document.getElementById('profileBranch').value.trim(),
    contact: document.getElementById('profileContact').value.trim(),
    setupAt: state.profile.setupAt
  };
  await dbPut('profile', updated);
  state.profile = updated;
  Cloud.queueSettings();
  updateProfileInitials();
  showToast('Details saved');
}

function handleResetAll() {
  const cloud = Cloud.enabled && Cloud.getStatus().signedIn;
  const pending = Cloud.getStatus().pending;
  const title = cloud ? 'Remove data from this phone?' : 'Erase all data?';
  const message = cloud
    ? `This removes every entry, reimbursement claim, employee and receipt from this phone and signs you out. Your cloud copy is not touched \u2014 sign in again to load it back.${pending ? ` ${pending} change${pending === 1 ? '' : 's'} not yet uploaded will be lost.` : ''}`
    : 'This permanently deletes every entry, reimbursement claim, employee, and your saved details from this device. This cannot be undone.';
  openConfirmOverSheet(null, title, message, async () => {
    await dbClearAll();
    state.profile = null;
    state.employees = [];
    state.transactions = [];
    state.reimbursements = [];
    state.pendingClaimAttachments = [];
    state.categories = defaultCategories();
    await saveCategories();
    heroAnimated = false;
    document.getElementById('mainApp').classList.add('hidden');
    document.getElementById('setupForm').reset();
    if (cloud) { await Cloud.signOut(); openSignIn(); showToast('Data removed from this phone'); return; }
    showSetup();
    showToast('All data erased');
  });
}

// ---------------------------------------------------------------------------
// Excel export
// ---------------------------------------------------------------------------

async function exportExcel() {
  try {
    await prepareReceiptsForExport(filterByRange(state.transactions, getReportRange()));
    await doExportExcel();
  } catch (err) {
    showToast(err && /receipt/i.test(err.message || '') ? err.message : 'Could not generate Excel file');
  }
}

function dataUrlToBytes(dataUrl) {
  const base64 = String(dataUrl || '').split(',')[1] || '';
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function crc32(bytes) {
  let crc = 0 ^ -1;
  for (let i = 0; i < bytes.length; i += 1) {
    crc ^= bytes[i];
    for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ (0xEDB88320 & -(crc & 1));
  }
  return (crc ^ -1) >>> 0;
}

function writeUint16(bytes, offset, value) { new DataView(bytes.buffer).setUint16(offset, value, true); }
function writeUint32(bytes, offset, value) { new DataView(bytes.buffer).setUint32(offset, value >>> 0, true); }
function readUint16(bytes, offset) { return new DataView(bytes.buffer, bytes.byteOffset).getUint16(offset, true); }
function readUint32(bytes, offset) { return new DataView(bytes.buffer, bytes.byteOffset).getUint32(offset, true); }

async function unzipWorkbook(bytes) {
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i -= 1) {
    if (readUint32(bytes, i) === 0x06054B50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('Invalid Excel archive');
  const count = readUint16(bytes, eocd + 10);
  let cursor = readUint32(bytes, eocd + 16);
  const decoder = new TextDecoder();
  const entries = new Map();
  for (let i = 0; i < count; i += 1) {
    if (readUint32(bytes, cursor) !== 0x02014B50) throw new Error('Invalid Excel directory');
    const method = readUint16(bytes, cursor + 10);
    const compressedSize = readUint32(bytes, cursor + 20);
    const nameLength = readUint16(bytes, cursor + 28);
    const extraLength = readUint16(bytes, cursor + 30);
    const commentLength = readUint16(bytes, cursor + 32);
    const localOffset = readUint32(bytes, cursor + 42);
    const name = decoder.decode(bytes.slice(cursor + 46, cursor + 46 + nameLength));
    const localNameLength = readUint16(bytes, localOffset + 26);
    const localExtraLength = readUint16(bytes, localOffset + 28);
    const compressed = bytes.slice(localOffset + 30 + localNameLength + localExtraLength, localOffset + 30 + localNameLength + localExtraLength + compressedSize);
    let content;
    if (method === 0) content = compressed;
    else if (method === 8 && 'DecompressionStream' in window) {
      content = new Uint8Array(await new Response(new Blob([compressed]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
    } else throw new Error('This browser cannot prepare the branded Excel export');
    entries.set(name, content);
    cursor += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

function zipWorkbook(entries) {
  const encoder = new TextEncoder();
  const chunks = [];
  const central = [];
  let offset = 0;
  entries.forEach((content, name) => {
    const filename = encoder.encode(name);
    const crc = crc32(content);
    const local = new Uint8Array(30 + filename.length + content.length);
    writeUint32(local, 0, 0x04034B50); writeUint16(local, 4, 20); writeUint16(local, 6, 0x0800);
    writeUint16(local, 8, 0); writeUint16(local, 10, 0); writeUint16(local, 12, 0);
    writeUint32(local, 14, crc); writeUint32(local, 18, content.length); writeUint32(local, 22, content.length);
    writeUint16(local, 26, filename.length); writeUint16(local, 28, 0); local.set(filename, 30); local.set(content, 30 + filename.length);
    chunks.push(local);
    const cd = new Uint8Array(46 + filename.length);
    writeUint32(cd, 0, 0x02014B50); writeUint16(cd, 4, 20); writeUint16(cd, 6, 20); writeUint16(cd, 8, 0x0800);
    writeUint16(cd, 10, 0); writeUint16(cd, 12, 0); writeUint16(cd, 14, 0); writeUint32(cd, 16, crc);
    writeUint32(cd, 20, content.length); writeUint32(cd, 24, content.length); writeUint16(cd, 28, filename.length);
    writeUint16(cd, 30, 0); writeUint16(cd, 32, 0); writeUint16(cd, 34, 0); writeUint16(cd, 36, 0); writeUint32(cd, 38, 0); writeUint32(cd, 42, offset);
    cd.set(filename, 46); central.push(cd); offset += local.length;
  });
  const centralSize = central.reduce((sum, part) => sum + part.length, 0);
  const end = new Uint8Array(22);
  writeUint32(end, 0, 0x06054B50); writeUint16(end, 4, 0); writeUint16(end, 6, 0);
  writeUint16(end, 8, entries.size); writeUint16(end, 10, entries.size); writeUint32(end, 12, centralSize); writeUint32(end, 16, offset); writeUint16(end, 20, 0);
  const result = new Uint8Array(offset + centralSize + end.length);
  let cursor = 0;
  [...chunks, ...central, end].forEach((part) => { result.set(part, cursor); cursor += part.length; });
  return result;
}

function xmlText(entries, name) { return new TextDecoder().decode(entries.get(name)); }
function setXmlText(entries, name, text) { entries.set(name, new TextEncoder().encode(text)); }
function xmlEscape(value) { return String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }

function fitDrawingImage(image, maxWidthPx, maxHeightPx) {
  const sourceWidth = image.width || maxWidthPx;
  const sourceHeight = image.height || maxHeightPx;
  const scale = Math.min(maxWidthPx / sourceWidth, maxHeightPx / sourceHeight, 1);
  return {
    ...image,
    widthEmu: Math.round(sourceWidth * scale * 9525),
    heightEmu: Math.round(sourceHeight * scale * 9525)
  };
}

function addDrawingToSheet(entries, sheetNumber, drawingNumber, images) {
  if (!images.length) return;
  const sheetPath = `xl/worksheets/sheet${sheetNumber}.xml`;
  const relPath = `xl/worksheets/_rels/sheet${sheetNumber}.xml.rels`;
  const drawingPath = `xl/drawings/drawing${drawingNumber}.xml`;
  const drawingRelPath = `xl/drawings/_rels/drawing${drawingNumber}.xml.rels`;
  let sheetXml = xmlText(entries, sheetPath);
  if (!/xmlns:r=/.test(sheetXml)) sheetXml = sheetXml.replace('<worksheet', '<worksheet xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"');
  sheetXml = sheetXml.replace('</worksheet>', '<drawing r:id="rId1"/></worksheet>');
  setXmlText(entries, sheetPath, sheetXml);
  setXmlText(entries, relPath, '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing" Target="../drawings/drawing' + drawingNumber + '.xml"/></Relationships>');
  const anchors = images.map((image, index) => {
    const fromRow = image.row || 0;
    const fromCol = image.col || 0;
    const toRow = fromRow + (image.rowSpan || 1);
    const toCol = fromCol + (image.colSpan || 2);
    const picture = `<xdr:pic><xdr:nvPicPr><xdr:cNvPr id="${index + 1}" name="${xmlEscape(image.name)}"/><xdr:cNvPicPr/></xdr:nvPicPr><xdr:blipFill><a:blip r:embed="rId${index + 1}"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill><xdr:spPr><a:xfrm/><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic>`;
    if (image.widthEmu && image.heightEmu) {
      return `<xdr:oneCellAnchor><xdr:from><xdr:col>${fromCol}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${fromRow}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from><xdr:ext cx="${image.widthEmu}" cy="${image.heightEmu}"/>${picture}<xdr:clientData/></xdr:oneCellAnchor>`;
    }
    return `<xdr:twoCellAnchor editAs="oneCell"><xdr:from><xdr:col>${fromCol}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${fromRow}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from><xdr:to><xdr:col>${toCol}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${toRow}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:to>${picture}<xdr:clientData/></xdr:twoCellAnchor>`;
  }).join('');
  setXmlText(entries, drawingPath, '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' + anchors + '</xdr:wsDr>');
  const rels = images.map((image, index) => `<Relationship Id="rId${index + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/${image.fileName}"/>`).join('');
  setXmlText(entries, drawingRelPath, '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' + rels + '</Relationships>');
}

async function brandExcelWorkbook(rawWorkbook, receiptImages) {
  const entries = await unzipWorkbook(new Uint8Array(rawWorkbook));
  const logoBytes = dataUrlToBytes(await getExportLogoDataUrl());
  // Use an exact one-cell extent. Excel's row/column anchors otherwise
  // squeeze this 3.45:1 brand mark into a near-square cell.
  const allImages = [{
    name: 'WOFL Logo', mime: 'image/png', bytes: logoBytes, fileName: 'wofl-logo.png',
    row: 0, col: 0, widthEmu: 2857500, heightEmu: 828675
  }];
  const receiptDrawingImages = receiptImages.map((preview, index) => ({
    name: preview.name,
    mime: 'image/jpeg',
    bytes: dataUrlToBytes(preview.dataUrl),
    fileName: `receipt-${index + 1}.jpg`,
    row: 3 + preview.billRow,
    col: 6,
    rowSpan: 1,
    colSpan: 2,
    ledgerRow: preview.ledgerRow,
    pageRow: 2 + preview.pageRow
  }));
  allImages.forEach((image) => entries.set(`xl/media/${image.fileName}`, image.bytes));
  receiptDrawingImages.forEach((image) => entries.set(`xl/media/${image.fileName}`, image.bytes));
  let types = xmlText(entries, '[Content_Types].xml');
  if (!types.includes('Extension="png"')) types = types.replace('</Types>', '<Default Extension="png" ContentType="image/png"/></Types>');
  if (!types.includes('Extension="jpg"')) types = types.replace('</Types>', '<Default Extension="jpg" ContentType="image/jpeg"/></Types>');
  const drawingNumbers = receiptImages.length ? [1, 2, 3, 4] : [1];
  drawingNumbers.forEach((drawingNumber) => {
    const override = `<Override PartName="/xl/drawings/drawing${drawingNumber}.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>`;
    if (!types.includes(`/xl/drawings/drawing${drawingNumber}.xml`)) types = types.replace('</Types>', override + '</Types>');
  });
  setXmlText(entries, '[Content_Types].xml', types);
  addDrawingToSheet(entries, 1, 1, allImages);
  const transactionPreviews = [];
  receiptDrawingImages.forEach((image) => {
    if (transactionPreviews.some((preview) => preview.row === image.ledgerRow)) return;
    transactionPreviews.push({ ...image, row: image.ledgerRow, col: 10, rowSpan: 1, colSpan: 2 });
  });
  addDrawingToSheet(entries, 2, 2, transactionPreviews.map((image) => fitDrawingImage(image, 155, 96)));
  addDrawingToSheet(entries, 3, 3, receiptDrawingImages.map((image) => fitDrawingImage(image, 155, 96)));
  const fullPagePreviews = receiptDrawingImages.map((image) => fitDrawingImage({ ...image, row: image.pageRow, col: 0 }, 760, 560));
  addDrawingToSheet(entries, 4, 4, fullPagePreviews);
  return zipWorkbook(entries);
}

function downloadBlob(bytes, filename, type) {
  const url = URL.createObjectURL(new Blob([bytes], { type }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function doExportExcel() {
  await window.woflLoadXlsx();
  const range = getReportRange();
  const list = filterByRange(state.transactions, range)
    .slice()
    .sort((a, b) => (a.date + a.createdAt).localeCompare(b.date + b.createdAt));
  const totals = computeTotals(list);
  const p = state.profile;

  const wb = XLSX.utils.book_new();

  const summaryRows = [
    [], [], [], [], [],
    ['WOFL Petty Cash Tracking'],
    [],
    ['Prepared by', p.fullName],
    ['Designation', p.designation],
    ['Branch', p.branch],
    ['Contact', p.contact || '\u2014'],
    ['Period', rangeLabel(range)],
    ['Generated', new Date().toLocaleString('en-GB')],
    [],
    ['Summary', 'Amount (AED)'],
    ['Cash received', totals.received],
    ['Total expenses', totals.expenses],
    ['Transferred out', totals.transferred],
    ['Net balance', totals.balance],
    [],
    ['Expense breakdown', 'Amount (AED)']
  ];
  reportCategories(list).forEach((cat) => {
    summaryRows.push([categoryLabel(cat), sumByCategory(list, cat)]);
    reportSubcategories(cat, list).forEach((sub) => {
      summaryRows.push(['   ' + sub, sumBySubcategory(list, cat, sub)]);
    });
  });
  const wsSummary = XLSX.utils.aoa_to_sheet(summaryRows);
  wsSummary['!cols'] = [{ wch: 34 }, { wch: 22 }];
  wsSummary['!rows'] = [{ hpt: 70 }];
  XLSX.utils.book_append_sheet(wb, wsSummary, 'Summary');

  const ledgerRows = [['Date', 'Type', 'Category', 'Subcategory', 'Employee / Source', 'In (Dr)', 'Out (Cr)', 'Notes', 'Vendor', 'Invoice number', 'VAT amount (AED)', 'Vendor TRN', 'Recorded by', 'Bills attached', 'Running balance', 'Bill preview']];
  const statement = woflLedger();
  ledgerRows.push(['', 'Opening balance', '', '', '', '', '', '', '', '', '', '', '', '', statement.opening, '']);
  statement.rows.forEach(({ t, moneyIn, moneyOut, balance }) => {
    ledgerRows.push([
      formatDate(t.date),
      typeLabel(t.type),
      t.type === 'expense' ? (window.woflSplit(t).length > 1 ? window.woflSplitText(t) : categoryLabel(t.category)) : '',
      t.type === 'expense' ? (t.subcategory || '') : '',
      t.type === 'transfer' ? t.employeeName : (t.type === 'received' ? sourceLabel(t) : ''),
      moneyIn || '',
      moneyOut || '',
      t.notes || '',
      t.vendor || '',
      t.invoiceNumber || '',
      t.vatAmount ?? '',
      t.vendorTrn || '',
      t.recordedBy || '',
      transactionAttachments(t).map((attachment) => attachment.name).join('; '),
      balance,
      transactionAttachments(t).some(attachmentIsImage) ? 'Preview at right' : ''
    ]);
  });
  const wsLedger = XLSX.utils.aoa_to_sheet(ledgerRows);
  wsLedger['!cols'] = [{ wch: 12 }, { wch: 10 }, { wch: 22 }, { wch: 28 }, { wch: 22 }, { wch: 14 }, { wch: 14 }, { wch: 30 }, { wch: 24 }, { wch: 20 }, { wch: 16 }, { wch: 18 }, { wch: 16 }, { wch: 32 }, { wch: 16 }, { wch: 18 }];
  wsLedger['!rows'] = ledgerRows.map((_, index) => (index ? { hpt: 82 } : {}));
  XLSX.utils.book_append_sheet(wb, wsLedger, 'Transactions');

  const receipts = [];
  list.forEach((t) => exportableAttachments(t).forEach((attachment) => receipts.push({ transaction: t, attachment })));
  const attachmentPreviews = await buildAttachmentPreviews(receipts);
  const receiptRows = [['WOFL Petty Cash — Bill attachments'], [], ['Transaction date', 'Type', 'Description', 'Amount (AED)', 'File name', 'File type', 'Image preview']];
  receipts.forEach(({ transaction, attachment }) => receiptRows.push([
    formatDate(transaction.date), typeLabel(transaction.type), entryTitle(transaction), transaction.amount,
    attachment.name, attachmentIsImage(attachment) ? 'Image receipt' : 'PDF receipt', attachmentIsImage(attachment) ? 'Preview shown at right' : 'Rendered on Receipt pages sheet'
  ]));
  if (!receipts.length) receiptRows.push(['No bills attached in this report period.']);
  const wsReceipts = XLSX.utils.aoa_to_sheet(receiptRows);
  wsReceipts['!cols'] = [{ wch: 16 }, { wch: 14 }, { wch: 28 }, { wch: 15 }, { wch: 32 }, { wch: 18 }, { wch: 23 }, { wch: 18 }];
  wsReceipts['!rows'] = receiptRows.map((_, index) => (index >= 3 ? { hpt: 82 } : {}));
  XLSX.utils.book_append_sheet(wb, wsReceipts, 'Bill attachments');

  const fullPageRows = [['WOFL Petty Cash — Receipt pages'], ['Full-size bill previews for management review']];
  const imageReceipts = attachmentPreviews.map((preview, index) => {
    const pageRow = fullPageRows.length + 1;
    fullPageRows.push([`${formatDate(preview.transaction.date)} · ${entryTitle(preview.transaction)} · ${preview.name}`]);
    for (let row = 0; row < 22; row += 1) fullPageRows.push([]);
    const originalIndex = receipts.indexOf(preview);
    const receiptIndex = preview.receiptIndex !== undefined ? preview.receiptIndex : originalIndex;
    return {
      ...preview,
      billRow: index,
      ledgerRow: list.indexOf(preview.transaction) + 1,
      pageRow,
      receiptIndex
    };
  });
  if (!imageReceipts.length) fullPageRows.push(['No image bill previews are available in this report period.']);
  const wsReceiptPages = XLSX.utils.aoa_to_sheet(fullPageRows);
  wsReceiptPages['!cols'] = Array.from({ length: 10 }, () => ({ wch: 13 }));
  wsReceiptPages['!rows'] = fullPageRows.map((_, index) => ({ hpt: index < 2 ? 22 : 20 }));
  XLSX.utils.book_append_sheet(wb, wsReceiptPages, 'Receipt pages');
  const rawWorkbook = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  const brandedWorkbook = await brandExcelWorkbook(rawWorkbook, imageReceipts);
  downloadBlob(brandedWorkbook, `WOFL-Petty-Cash-${todayISO()}.xlsx`, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  showToast('Excel file downloaded');
}

// ---------------------------------------------------------------------------
// JPEG + PDF report exports
// ---------------------------------------------------------------------------

function renderReportReceipts(list) {
  const section = document.getElementById('rtReceipts');
  const container = document.getElementById('rtReceiptList');
  container.innerHTML = '';
  const receipts = [];
  list.forEach((transaction) => exportableAttachments(transaction).forEach((attachment) => receipts.push({ transaction, attachment })));
  section.classList.toggle('hidden', receipts.length === 0);
  if (!receipts.length) return receipts;
  container.className = 'rt-receipt-list';
  receipts.forEach(({ transaction, attachment }) => {
    const card = document.createElement('div');
    card.className = 'rt-receipt';
    if (attachmentIsImage(attachment)) {
      const image = document.createElement('img');
      image.src = attachmentDataUrl(attachment);
      image.alt = `Bill for ${entryTitle(transaction)}`;
      card.appendChild(image);
    } else {
      const pdf = document.createElement('div');
      pdf.className = 'rt-receipt-pdf';
      pdf.textContent = 'PDF bill attached to this report';
      card.appendChild(pdf);
    }
    const meta = document.createElement('div');
    meta.className = 'rt-receipt-meta';
    meta.textContent = `${formatDate(transaction.date)} · ${entryTitle(transaction)}\n${attachment.name}`;
    card.appendChild(meta);
    container.appendChild(card);
  });
  return receipts;
}

function populateReportTemplate() {
  const range = getReportRange();
  const list = filterByRange(state.transactions, range);
  const totals = computeTotals(list);
  const p = state.profile;

  // An inline image avoids file:// security restrictions in html2canvas, so
  // PDF/JPEG export remains usable when the app is opened by double-clicking.
  document.querySelector('#reportTemplate .rt-logo').src = './assets/wofl-logo.png';

  document.getElementById('rtPeriod').textContent = rangeLabel(range);
  document.getElementById('rtName').textContent = p.fullName;
  document.getElementById('rtDesignation').textContent = p.designation;
  document.getElementById('rtBranch').textContent = p.branch;
  document.getElementById('rtGenerated').textContent = new Date().toLocaleString('en-GB');
  document.getElementById('rtReceived').textContent = formatMoney(totals.received);
  document.getElementById('rtExpenses').textContent = formatMoney(totals.expenses);
  document.getElementById('rtTransferred').textContent = formatMoney(totals.transferred);
  document.getElementById('rtBalance').textContent = formatMoney(totals.balance);
  const categoryBreakdown = document.getElementById('rtCategoryBreakdown');
  categoryBreakdown.innerHTML = '';
  reportCategories(list).forEach((category) => {
    const row = document.createElement('div');
    row.className = 'rt-breakdown-row';
    const label = document.createElement('span');
    label.textContent = categoryLabel(category);
    const amount = document.createElement('strong');
    amount.textContent = formatMoney(sumByCategory(list, category));
    row.append(label, amount);
    categoryBreakdown.appendChild(row);
  });
  document.getElementById('rtCount').textContent = `${list.length} ${list.length === 1 ? 'entry' : 'entries'} in this period`;
  const receipts = renderReportReceipts(list);
  return { list, receipts };
}

function loadCanvasImage(dataUrl) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('A report image could not be loaded'));
    image.src = dataUrl;
  });
}

function drawCanvasText(ctx, text, x, y, maxWidth, lineHeight) {
  const words = String(text || '').split(/\s+/).filter(Boolean);
  let line = '';
  let currentY = y;
  words.forEach((word) => {
    const candidate = line ? `${line} ${word}` : word;
    if (line && ctx.measureText(candidate).width > maxWidth) {
      ctx.fillText(line, x, currentY);
      currentY += lineHeight;
      line = word;
    } else {
      line = candidate;
    }
  });
  if (line) ctx.fillText(line, x, currentY);
  return currentY;
}

// Native canvas rendering is deliberately used here instead of HTML capture.
// It works in browsers and Android webviews even when the app is opened via
// file://, where html2canvas cannot safely read local logo/receipt files.
async function renderReportCanvas(includeReceipts = true) {
  const report = populateReportTemplate();
  const range = getReportRange();
  const totals = computeTotals(report.list);
  const receiptHeight = includeReceipts ? report.receipts.reduce((sum, item) => sum + (attachmentIsImage(item.attachment) ? 370 : 110), 0) : 0;
  const categoryHeight = Math.max(0, reportCategories(report.list).length - 4) * 44;
  const canvas = document.createElement('canvas');
  const width = 1440;
  const height = Math.max(1560, 1220 + categoryHeight + receiptHeight);
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);

  const logo = await loadCanvasImage(await getExportLogoDataUrl());
  // Keep the supplied WOFL mark at its original 1308:379 aspect ratio.
  const logoHeight = 82;
  const logoWidth = logoHeight * (1308 / 379);
  ctx.drawImage(logo, 70, 58, logoWidth, logoHeight);
  ctx.fillStyle = '#3B2A20';
  ctx.font = '700 42px Arial';
  ctx.fillText('WOFL Petty Cash Tracking', 70, 205);
  ctx.fillStyle = '#6B5847';
  ctx.font = '28px Arial';
  ctx.fillText(rangeLabel(range), 70, 247);
  ctx.fillRect(70, 278, 1300, 2);

  const details = [
    ['Prepared by', state.profile.fullName], ['Designation', state.profile.designation],
    ['Branch', state.profile.branch], ['Generated', new Date().toLocaleString('en-GB')]
  ];
  details.forEach((detail, index) => {
    const x = 70 + (index % 2) * 650;
    const y = 338 + Math.floor(index / 2) * 100;
    ctx.fillStyle = '#6B5847'; ctx.font = '24px Arial'; ctx.fillText(detail[0], x, y);
    ctx.fillStyle = '#3B2A20'; ctx.font = '700 30px Arial'; ctx.fillText(detail[1], x, y + 38);
  });

  const summary = [
    ['Cash received', formatMoney(totals.received)], ['Total expenses', formatMoney(totals.expenses)],
    ['Transferred out', formatMoney(totals.transferred)], ['Net balance', formatMoney(totals.balance)]
  ];
  summary.forEach((item, index) => {
    const x = 70 + (index % 2) * 650;
    const y = 550 + Math.floor(index / 2) * 156;
    ctx.fillStyle = index === 3 ? '#3B2A20' : '#F7F2EC';
    ctx.fillRect(x, y, 600, 126);
    ctx.strokeStyle = '#D8CEC5'; ctx.lineWidth = 2; ctx.strokeRect(x, y, 600, 126);
    ctx.fillStyle = index === 3 ? '#FFFFFF' : '#6B5847'; ctx.font = '25px Arial'; ctx.fillText(item[0], x + 24, y + 42);
    ctx.fillStyle = index === 3 ? '#FFFFFF' : '#3B2A20'; ctx.font = '700 36px Arial'; ctx.fillText(item[1], x + 24, y + 91);
  });

  let y = 905;
  ctx.fillStyle = '#3B2A20'; ctx.font = '700 30px Arial'; ctx.fillText('Expense breakdown', 70, y);
  y += 46;
  reportCategories(report.list).forEach((category) => {
    ctx.fillStyle = '#6B5847'; ctx.font = '27px Arial'; ctx.fillText(categoryLabel(category), 70, y);
    ctx.fillStyle = '#3B2A20'; ctx.font = '700 27px Arial';
    ctx.textAlign = 'right'; ctx.fillText(formatMoney(sumByCategory(report.list, category)), 1370, y); ctx.textAlign = 'left';
    y += 44;
  });
  ctx.fillStyle = '#6B5847'; ctx.font = '24px Arial'; ctx.fillText(`${report.list.length} ${report.list.length === 1 ? 'entry' : 'entries'} in this period`, 70, y + 24);
  y += 92;

  if (includeReceipts && report.receipts.length) {
    ctx.strokeStyle = '#D8CEC5'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(70, y); ctx.lineTo(1370, y); ctx.stroke();
    y += 54;
    ctx.fillStyle = '#3B2A20'; ctx.font = '700 30px Arial'; ctx.fillText('Attached bills and receipts', 70, y);
    y += 44;
    for (const { transaction, attachment } of report.receipts) {
      const cardHeight = attachmentIsImage(attachment) ? 340 : 90;
      ctx.fillStyle = '#F7F2EC'; ctx.fillRect(70, y, 1300, cardHeight);
      ctx.strokeStyle = '#D8CEC5'; ctx.strokeRect(70, y, 1300, cardHeight);
      if (attachmentIsImage(attachment)) {
        const image = await loadCanvasImage(attachmentDataUrl(attachment));
        const ratio = Math.min(410 / image.width, 260 / image.height);
        const imageWidth = image.width * ratio;
        const imageHeight = image.height * ratio;
        ctx.drawImage(image, 94, y + 30 + (260 - imageHeight) / 2, imageWidth, imageHeight);
        ctx.fillStyle = '#3B2A20'; ctx.font = '700 27px Arial';
        drawCanvasText(ctx, entryTitle(transaction), 550, y + 72, 760, 34);
        ctx.fillStyle = '#6B5847'; ctx.font = '24px Arial';
        drawCanvasText(ctx, `${formatDate(transaction.date)} · ${attachment.name}`, 550, y + 144, 760, 31);
      } else {
        ctx.fillStyle = '#B5502F'; ctx.font = '700 27px Arial'; ctx.fillText('PDF bill attached to this report', 94, y + 40);
        ctx.fillStyle = '#6B5847'; ctx.font = '24px Arial'; ctx.fillText(`${formatDate(transaction.date)} · ${attachment.name}`, 94, y + 74);
      }
      y += cardHeight + 22;
    }
  }
  return canvas;
}

async function exportImage() {
  try {
    await prepareReceiptsForExport(filterByRange(state.transactions, getReportRange()));
    const report = await renderReportCanvas();
    // Stack the cash statement under the summary in one image.
    const parts = [report, ...woflStatementPages()];
    const canvas = Object.assign(document.createElement('canvas'), { width: report.width, height: parts.reduce((sum, part) => sum + part.height, 0) });
    parts.reduce((y, part) => { canvas.getContext('2d').drawImage(part, 0, y); return y + part.height; }, 0);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.92);
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = `WOFL-Petty-Cash-${todayISO()}.jpg`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    showToast('JPEG report downloaded');
  } catch (err) {
    showToast(err && /receipt/i.test(err.message || '') ? err.message : 'Could not generate JPEG report');
  }
}

function concatBytes(parts) {
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const output = new Uint8Array(total);
  let offset = 0;
  parts.forEach((part) => { output.set(part, offset); offset += part.length; });
  return output;
}

function pdfLiteral(value) {
  return String(value || '').replace(/[^\x20-\x7E]/g, '_').replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

async function createPdfReport(canvas, receipts) {
  const encoder = new TextEncoder();
  const objects = [];
  const addObject = (content) => { objects.push(content instanceof Uint8Array ? content : encoder.encode(content)); return objects.length; };
  const setObject = (id, content) => { objects[id - 1] = content instanceof Uint8Array ? content : encoder.encode(content); };
  const streamObject = (content) => {
    const bytes = content instanceof Uint8Array ? content : encoder.encode(content);
    return addObject(concatBytes([encoder.encode(`<< /Length ${bytes.length} >>\nstream\n`), bytes, encoder.encode('\nendstream')]));
  };
  const imageObject = (bytes, width, height) => addObject(concatBytes([
    encoder.encode(`<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${bytes.length} >>\nstream\n`),
    bytes,
    encoder.encode('\nendstream')
  ]));
  const pageWidth = 595;
  const pageHeight = 842;
  const pageMargin = 24;
  addObject(''); // Catalog (object 1) is finalized once every page is known.
  addObject(''); // Pages tree (object 2) is finalized once every page is known.
  const fontId = addObject('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  const pages = [];
  const addImagePage = (bytes, imageWidth, imageHeight) => {
    const imageId = imageObject(bytes, imageWidth, imageHeight);
    const scale = Math.min((pageWidth - pageMargin * 2) / imageWidth, (pageHeight - pageMargin * 2) / imageHeight);
    const width = imageWidth * scale;
    const height = imageHeight * scale;
    const x = (pageWidth - width) / 2;
    const y = (pageHeight - height) / 2;
    const contentId = streamObject(`q\n${width.toFixed(2)} 0 0 ${height.toFixed(2)} ${x.toFixed(2)} ${y.toFixed(2)} cm\n/Im0 Do\nQ`);
    pages.push({ contentId, imageId, annotations: [], files: [] });
    return pages.length - 1;
  };
  const summaryPageIndex = addImagePage(dataUrlToBytes(canvas.toDataURL('image/jpeg', 0.92)), canvas.width, canvas.height);
  woflStatementPages().forEach((page) => addImagePage(dataUrlToBytes(page.toDataURL('image/jpeg', 0.92)), page.width, page.height));
  const renderedPreviews = await buildAttachmentPreviews(receipts);
  const receiptViews = [];
  receipts.forEach((receipt, receiptIndex) => {
    const previews = renderedPreviews.filter((preview) => preview.receiptIndex === receiptIndex);
    if (previews.length) {
      previews.forEach((preview) => receiptViews.push({ receipt, receiptIndex, preview }));
    } else {
      receiptViews.push({ receipt, receiptIndex, preview: null });
    }
  });
  const viewPages = [];
  for (const view of receiptViews) {
    if (view.preview) {
      const image = await loadCanvasImage(view.preview.dataUrl);
      viewPages.push(addImagePage(dataUrlToBytes(view.preview.dataUrl), image.naturalWidth || image.width, image.naturalHeight || image.height));
    } else {
      const title = pdfLiteral('Original PDF bill attached');
      const detail = pdfLiteral(`${formatDate(view.receipt.transaction.date)} - ${view.receipt.attachment.name}`);
      const instruction = pdfLiteral('This viewer could not render the source PDF. Open the original file from the attachment icon.');
      const contentId = streamObject(`BT\n/F1 22 Tf\n56 770 Td\n(${title}) Tj\n0 -42 Td\n/F1 14 Tf\n(${detail}) Tj\n0 -32 Td\n(${instruction}) Tj\nET`);
      pages.push({ contentId, imageId: null, annotations: [], files: [] });
      viewPages.push(pages.length - 1);
    }
  }
  const attachmentDefinitions = receipts.map(({ transaction, attachment }, index) => {
    const fileBytes = dataUrlToBytes(attachmentDataUrl(attachment));
    const name = safeAttachmentName(`${transaction.date}-${index + 1}-${attachment.name}`, `receipt-${index + 1}`);
    const subtype = attachmentIsImage(attachment) ? 'image#2Fjpeg' : 'application#2Fpdf';
    const fileId = addObject(concatBytes([encoder.encode(`<< /Type /EmbeddedFile /Subtype /${subtype} /Params << /Size ${fileBytes.length} >> /Length ${fileBytes.length} >>\nstream\n`), fileBytes, encoder.encode('\nendstream')]));
    const specId = addObject(`<< /Type /Filespec /F (${pdfLiteral(name)}) /UF (${pdfLiteral(name)}) /Desc (Original bill file) /EF << /F ${fileId} 0 R >> /AFRelationship /Data >>`);
    const relatedPages = viewPages.filter((_, viewIndex) => receiptViews[viewIndex].receiptIndex === index);
    const annotationTargets = relatedPages.length ? relatedPages : [summaryPageIndex];
    annotationTargets.forEach((targetPage) => {
      const annotationId = addObject(`<< /Type /Annot /Subtype /FileAttachment /Rect [24 24 48 48] /FS ${specId} 0 R /Name /PushPin /Contents (Open original bill: ${pdfLiteral(name)}) >>`);
      pages[targetPage].annotations.push(annotationId);
      pages[targetPage].files.push(specId);
    });
    return { name, specId };
  });
  const pageIds = pages.map((page) => {
    const xObjects = page.imageId ? ` /XObject << /Im0 ${page.imageId} 0 R >>` : '';
    const annotationRefs = page.annotations.length ? ` /Annots [ ${page.annotations.map((id) => `${id} 0 R`).join(' ')} ]` : '';
    const fileRefs = page.files.length ? ` /AF [ ${page.files.map((id) => `${id} 0 R`).join(' ')} ]` : '';
    return addObject(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidth} ${pageHeight}] /Resources << /Font << /F1 ${fontId} 0 R >>${xObjects} >> /Contents ${page.contentId} 0 R${annotationRefs}${fileRefs} >>`);
  });
  const attachmentNames = attachmentDefinitions.map((item) => `(${pdfLiteral(item.name)}) ${item.specId} 0 R`).join(' ');
  const allAssociated = attachmentDefinitions.map((item) => `${item.specId} 0 R`).join(' ');
  setObject(1, `<< /Type /Catalog /Pages 2 0 R${attachmentDefinitions.length ? ` /Names << /EmbeddedFiles << /Names [ ${attachmentNames} ] >> >> /AF [ ${allAssociated} ]` : ''} >>`);
  setObject(2, `<< /Type /Pages /Kids [ ${pageIds.map((id) => `${id} 0 R`).join(' ')} ] /Count ${pageIds.length} >>`);
  const header = encoder.encode('%PDF-1.7\n%\xE2\xE3\xCF\xD3\n');
  const parts = [header];
  const offsets = [0];
  let length = header.length;
  objects.forEach((object, index) => {
    offsets[index + 1] = length;
    const prefix = encoder.encode(`${index + 1} 0 obj\n`);
    const suffix = encoder.encode('\nendobj\n');
    parts.push(prefix, object, suffix);
    length += prefix.length + object.length + suffix.length;
  });
  const xrefOffset = length;
  let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i += 1) xref += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  const trailer = `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;
  parts.push(encoder.encode(xref), encoder.encode(trailer));
  return concatBytes(parts);
}

async function exportPdf() {
  try {
    await prepareReceiptsForExport(filterByRange(state.transactions, getReportRange()));
    const report = populateReportTemplate();
    const canvas = await renderReportCanvas(false);
    const pdf = await createPdfReport(canvas, report.receipts);
    downloadBlob(pdf, `WOFL-Petty-Cash-${todayISO()}.pdf`, 'application/pdf');
    showToast(report.receipts.length ? 'PDF report and bill attachments downloaded' : 'PDF report downloaded');
  } catch (err) {
    showToast(err && /receipt/i.test(err.message || '') ? err.message : 'Could not generate PDF report');
  }
}

// ---------------------------------------------------------------------------
// Event binding
// ---------------------------------------------------------------------------

function bindEvents() {
  // Setup + profile forms
  document.getElementById('setupForm').addEventListener('submit', handleSetupSubmit);
  document.getElementById('profileForm').addEventListener('submit', handleProfileSubmit);
  document.getElementById('btnResetAll').addEventListener('click', handleResetAll);
  document.getElementById('authForm').addEventListener('submit', handleAuthSubmit);
  document.getElementById('passwordRecoveryForm').addEventListener('submit', handlePasswordRecoverySubmit);
  document.getElementById('btnRecoveryBack').addEventListener('click', openSignIn);
  document.getElementById('btnPasswordReset').addEventListener('click', handlePasswordReset);
  document.getElementById('btnAuthToggle').addEventListener('click', () => setAuthMode(authMode === 'signin' ? 'signup' : 'signin'));
  document.getElementById('btnAuthOffline').addEventListener('click', () => {
    document.getElementById('authScreen').classList.add('hidden');
    const done = authResolver; authResolver = null;
    if (done) done(false);
  });
  document.getElementById('btnSyncNow').addEventListener('click', () => { showToast('Syncing\u2026'); Cloud.syncNow(); });
  document.getElementById('btnSyncDetails').addEventListener('click', (event) => {
    const button = event.currentTarget;
    const expanded = button.getAttribute('aria-expanded') === 'true';
    button.setAttribute('aria-expanded', String(!expanded));
    button.textContent = expanded ? 'Show sync details' : 'Hide sync details';
    document.getElementById('syncQueue').classList.toggle('hidden', expanded);
    if (!expanded) renderSyncQueue();
  });
  document.getElementById('appearanceSelect').addEventListener('change', async (event) => {
    state.appearance = event.target.value;
    applyAppearance(state.appearance);
    await dbPut('settings', { id: 'appearance', value: state.appearance });
  });
  document.getElementById('btnSignOut').addEventListener('click', handleSignOut);
  document.getElementById('btnSignInCloud').addEventListener('click', openSignIn);
  document.getElementById('btnBannerSignIn').addEventListener('click', openSignIn);
  document.getElementById('btnAdminLink').addEventListener('click', () => { window.location.href = './admin.html'; });
  document.getElementById('navAdmin').addEventListener('click', () => { window.location.href = './admin.html'; });
  document.getElementById('btnBackupFirst').addEventListener('click', downloadBackup);
  document.getElementById('btnOverlayDone').addEventListener('click', () => { Cloud.dismissMigration(); hideCloudOverlay(); });
  document.getElementById('btnBackupData').addEventListener('click', downloadBackup);
  document.getElementById('btnRestoreData').addEventListener('click', () => document.getElementById('restoreBackupFile').click());
  document.getElementById('restoreBackupFile').addEventListener('change', handleRestoreBackupFile);
  document.getElementById('btnAddCategory').addEventListener('click', () => openCategoryModal('add-category'));
  document.getElementById('categoryList').addEventListener('click', handleCategoryListClick);
  document.getElementById('btnCloseCategoryModal').addEventListener('click', () => hideSheet('modalCategory'));
  document.getElementById('categoryForm').addEventListener('submit', handleCategorySubmit);
  document.getElementById('btnDeleteCategoryItem').addEventListener('click', handleDeleteCategoryItem);
  document.getElementById('btnNewClaim').addEventListener('click', () => {
    const form = document.getElementById('claimForm');
    const message = document.getElementById('claimFormMessage');
    const date = document.getElementById('claimDate');
    const category = document.getElementById('claimCategory');
    category.replaceChildren();
    const placeholder = document.createElement('option');
    placeholder.value = '';
    placeholder.textContent = 'Choose a category';
    category.appendChild(placeholder);
    state.categories.forEach((item) => {
      const option = document.createElement('option');
      option.value = item.name;
      option.textContent = item.name;
      category.appendChild(option);
    });
    date.max = todayISO();
    if (!date.value) date.value = todayISO();
    message.textContent = '';
    message.classList.remove('bad');
    form.classList.toggle('hidden');
    if (!form.classList.contains('hidden')) {
      const cloudStatus = Cloud.getStatus();
      if (!Cloud.enabled || !cloudStatus.signedIn || !cloudStatus.approved) {
        message.textContent = 'Sign in with an approved app account and sync once before submitting a claim. You can then submit while offline.';
        message.classList.add('bad');
      }
      form.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  });
  document.getElementById('btnCancelClaim').addEventListener('click', () => {
    document.getElementById('claimForm').reset();
    document.getElementById('claimForm').classList.add('hidden');
    state.pendingClaimAttachments = [];
    renderClaimAttachments();
  });
  document.getElementById('claimForm').addEventListener('submit', submitReimbursementClaim);
  document.getElementById('claimReceipts').addEventListener('change', handleClaimReceiptInput);
  document.getElementById('claimReceiptPreview').addEventListener('click', (event) => {
    const remove = event.target.closest('[data-claim-attachment-index]');
    if (!remove) return;
    state.pendingClaimAttachments.splice(Number(remove.dataset.claimAttachmentIndex), 1);
    renderClaimAttachments();
  });

  // Navigation
  document.querySelectorAll('[data-nav]').forEach((el) => {
    el.addEventListener('click', () => navigateTo(el.dataset.nav));
  });
  document.getElementById('btnProfile').addEventListener('click', () => navigateTo('profile'));

  // FAB + transaction modal
  document.getElementById('fabAdd').addEventListener('click', () => openTransactionModal());
  document.getElementById('btnCloseTxnModal').addEventListener('click', async () => {
    if (state.pendingVendorExpenseDraft && !state.editingTxnId && getActiveTxnType() === 'expense') {
      clearTimeout(vendorDraftSaveTimer);
      try {
        await saveVendorExpenseDraft();
      } catch (error) {
        showToast(`Could not save expense draft: ${error.message || error}`);
        return;
      }
    }
    hideSheet('modalTransaction');
  });
  document.getElementById('txnForm').addEventListener('submit', handleTxnSubmit);
  document.getElementById('txnForm').addEventListener('input', scheduleVendorExpenseDraftSave);
  document.getElementById('txnForm').addEventListener('change', scheduleVendorExpenseDraftSave);
  document.getElementById('btnDeleteTxn').addEventListener('click', handleDeleteTxn);
  document.getElementById('txnReceipt').addEventListener('change', handleReceiptInput);
  document.getElementById('txnReceiptPreview').addEventListener('click', (e) => {
    const remove = e.target.closest('[data-attachment-index]');
    if (!remove) return;
    state.pendingAttachments.splice(Number(remove.dataset.attachmentIndex), 1);
    renderPendingAttachments();
    scheduleVendorExpenseDraftSave();
  });
  document.querySelectorAll('#txnTypeSegment .segment').forEach((seg) => {
    seg.addEventListener('click', () => setTxnType(seg.dataset.type));
  });
  document.getElementById('txnVendor').addEventListener('change', () => {
    const vendor = state.vendors.find((item) => item.id === document.getElementById('txnVendor').value);
    document.getElementById('txnTrn').value = vendor ? vendor.vendorTrn : '';
    scheduleVendorExpenseDraftSave();
  });
  document.getElementById('btnToggleVendorRequest').addEventListener('click', () => {
    const form = document.getElementById('vendorRequestForm');
    form.classList.toggle('hidden');
    if (!form.classList.contains('hidden')) document.getElementById('vendorRequestName').focus();
  });
  document.getElementById('btnCancelVendorRequest').addEventListener('click', () => {
    document.getElementById('vendorRequestForm').classList.add('hidden');
  });
  document.getElementById('btnSubmitVendorRequest').addEventListener('click', submitVendorRequest);
  document.getElementById('btnRefreshVendors').addEventListener('click', refreshVendorDirectory);
  document.getElementById('txnCategory').addEventListener('change', (e) => populateSubcategories(e.target.value, ''));
  document.getElementById('txnSource').addEventListener('change', (e) => {
    const isEmployee = e.target.value === 'employee';
    document.getElementById('txnSourceEmployeeField').classList.toggle('hidden', !isEmployee);
    document.getElementById('txnSourceEmployee').required = isEmployee;
  });
  document.querySelectorAll('[data-add-employee-inline]').forEach((btn) => {
    btn.addEventListener('click', () => {
      hideSheet('modalTransaction');
      navigateTo('employees');
      setTimeout(() => openEmployeeModal(), 260);
    });
  });

  // Employees
  document.getElementById('btnAddEmployee').addEventListener('click', () => openEmployeeModal());
  document.getElementById('btnCloseEmpModal').addEventListener('click', () => hideSheet('modalEmployee'));
  document.getElementById('empForm').addEventListener('submit', handleEmpSubmit);
  document.getElementById('btnDeleteEmp').addEventListener('click', handleDeleteEmp);

  // History filters
  document.querySelectorAll('#typeFilters .chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      document.querySelectorAll('#typeFilters .chip').forEach((c) => c.classList.remove('chip-active'));
      chip.classList.add('chip-active');
      state.historyFilter.type = chip.dataset.type;
      renderHistory();
    });
  });
  document.getElementById('historyFrom').addEventListener('change', (e) => { state.historyFilter.from = e.target.value || null; renderHistory(); });
  document.getElementById('historyTo').addEventListener('change', (e) => { state.historyFilter.to = e.target.value || null; renderHistory(); });
  document.getElementById('btnClearHistoryFilter').addEventListener('click', () => {
    state.historyFilter = { type: 'all', from: null, to: null };
    document.getElementById('historyFrom').value = '';
    document.getElementById('historyTo').value = '';
    document.querySelectorAll('#typeFilters .chip').forEach((c) => c.classList.remove('chip-active'));
    document.querySelector('#typeFilters .chip[data-type="all"]').classList.add('chip-active');
    renderHistory();
  });

  // Reports
  document.querySelectorAll('#reportRangeChips .chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      document.querySelectorAll('#reportRangeChips .chip').forEach((c) => c.classList.remove('chip-active'));
      chip.classList.add('chip-active');
      state.reportFilter.range = chip.dataset.range;
      document.getElementById('reportCustomDates').classList.toggle('hidden', chip.dataset.range !== 'custom');
      renderReports();
    });
  });
  document.getElementById('reportFrom').addEventListener('change', (e) => { state.reportFilter.from = e.target.value || null; renderReports(); });
  document.getElementById('reportTo').addEventListener('change', (e) => { state.reportFilter.to = e.target.value || null; renderReports(); });
  document.getElementById('btnExportExcel').addEventListener('click', exportExcel);
  document.getElementById('btnExportPdf').addEventListener('click', exportPdf);
  document.getElementById('btnExportImage').addEventListener('click', exportImage);

  // Confirm modal
  document.getElementById('btnConfirmOk').addEventListener('click', async () => {
    const action = state.pendingConfirmAction;
    document.getElementById('modalConfirm').classList.add('hidden');
    state.pendingConfirmRestoreSheet = null;
    document.getElementById('modalOverlay').classList.add('hidden');
    unlockBodyScroll();
    if (action) await action();
  });
  document.getElementById('btnConfirmCancel').addEventListener('click', () => {
    document.getElementById('modalConfirm').classList.add('hidden');
    if (state.pendingConfirmRestoreSheet) {
      document.getElementById(state.pendingConfirmRestoreSheet).classList.remove('hidden');
    } else {
      document.getElementById('modalOverlay').classList.add('hidden');
      unlockBodyScroll();
    }
    state.pendingConfirmRestoreSheet = null;
  });

  // Overlay + Escape dismiss (transaction/employee sheets only — confirm has its own buttons)
  document.getElementById('modalOverlay').addEventListener('click', hideAllSheets);
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (!document.getElementById('modalTransaction').classList.contains('hidden')) hideSheet('modalTransaction');
    else if (!document.getElementById('modalEmployee').classList.contains('hidden')) hideSheet('modalEmployee');
    else if (!document.getElementById('modalCategory').classList.contains('hidden')) hideSheet('modalCategory');
  });
}

// ---------------------------------------------------------------------------
// Go
// ---------------------------------------------------------------------------

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
