/* ==========================================================================
   WOFL Petty Cash — cloud backup & sync layer (Supabase)

   Design rules
   - The phone stays offline-first. Every change is written to IndexedDB first,
     then queued in an "outbox" and sent when there is a connection.
   - Photos never go into the database. They are compressed on the phone
     (target ~80 KB), uploaded to Supabase Storage, and the local copy is
     deleted as soon as the upload succeeds. The entry keeps only a path.
   - Existing (legacy) data on a phone is adopted on first sign-in: every
     entry/employee gets a stable id, photos are re-compressed, uploaded, and
     only then removed from the phone.
   - If config.js has no URL/key, this file does nothing and the app behaves
     exactly like the old local-only version.
   ========================================================================== */
(function () {
  'use strict';

  const cfg = window.WOFL_CLOUD || {};
  const enabled = !!(cfg.url && cfg.anonKey && window.supabase && window.supabase.createClient);

  window.woflClient = () => (enabled ? client() : null);
  const BUCKET = 'receipts';
  const TARGET_BYTES = Math.round((cfg.receiptTargetKB || 140) * 1024);
  const MAX_SIDE = cfg.receiptMaxSide || 2000;
  const MIN_SIDE = 720;
  const PDF_KEEP_BYTES = 150 * 1024;      // small PDFs are stored as-is
  const PDF_FALLBACK_MAX_BYTES = 480 * 1024; // bucket limit is 512 KB
  const PDF_MAX_PAGES = 6;
  const PAGE_SIZE = 500;
  // A row can be committed just after a sync has read past its timestamp, so each
  // sync starts a little before the last row it saw.
  const SYNC_OVERLAP_MS = 5000;
  const since = (cursor) => {
    const ms = Date.parse(cursor);
    return Number.isFinite(ms) ? new Date(ms - SYNC_OVERLAP_MS).toISOString() : cursor;
  };

  let sb = null;
  let host = null;
  let syncing = false;
  let syncAgain = false;
  let syncTimer = null;
  let started = false;

  const status = {
    signedIn: false, userId: null, isAdmin: false, approved: false, email: '', phase: enabled ? 'signed-out' : 'off',
    pending: 0, errors: 0, lastSyncAt: null, message: '',
    migration: null
  };
  const listeners = [];
  function emit() { listeners.forEach((fn) => { try { fn(status); } catch (_) { /* UI errors must not break sync */ } }); }
  function setStatus(patch) { Object.assign(status, patch); emit(); }

  // -------------------------------------------------------------------------
  // Ids
  // -------------------------------------------------------------------------
  function newUid() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    const b = new Uint8Array(16);
    (window.crypto || { getRandomValues: (a) => a.map(() => Math.floor(Math.random() * 256)) }).getRandomValues(b);
    b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
    const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
    return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
  }

  // Deterministic UUID-shaped id (cyrb128). Legacy records get the SAME id on
  // every phone that holds the same record, so a backup file restored onto two
  // phones does not create duplicates in the cloud.
  function hashUid(str) {
    let h1 = 1779033703, h2 = 3144134277, h3 = 1013904242, h4 = 2773480762;
    for (let i = 0; i < str.length; i += 1) {
      const k = str.charCodeAt(i);
      h1 = h2 ^ Math.imul(h1 ^ k, 597399067);
      h2 = h3 ^ Math.imul(h2 ^ k, 2869860233);
      h3 = h4 ^ Math.imul(h3 ^ k, 951274213);
      h4 = h1 ^ Math.imul(h4 ^ k, 2716044179);
    }
    h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067);
    h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233);
    h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213);
    h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179);
    h1 ^= (h2 ^ h3 ^ h4); h2 ^= h1; h3 ^= h1; h4 ^= h1;
    const hex = [h1, h2, h3, h4].map((n) => (n >>> 0).toString(16).padStart(8, '0')).join('');
    const variant = '89ab'[parseInt(hex[16], 16) % 4];
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-${variant}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
  }

  // -------------------------------------------------------------------------
  // Image / PDF compression
  // -------------------------------------------------------------------------
  function canvasToBlob(canvas, type, quality) {
    return new Promise((resolve) => canvas.toBlob((b) => resolve(b), type, quality));
  }

  let webpSupport = null;
  async function supportsWebp() {
    if (webpSupport !== null) return webpSupport;
    try {
      const c = document.createElement('canvas');
      c.width = c.height = 4;
      const b = await canvasToBlob(c, 'image/webp', 0.5);
      webpSupport = !!(b && b.type === 'image/webp');
    } catch (_) { webpSupport = false; }
    return webpSupport;
  }

  async function decodeImage(blob) {
    if (window.createImageBitmap) {
      try { return await createImageBitmap(blob, { imageOrientation: 'from-image' }); } catch (_) { /* fall through */ }
      try { return await createImageBitmap(blob); } catch (_) { /* fall through */ }
    }
    const url = URL.createObjectURL(blob);
    try {
      const img = new Image();
      await new Promise((resolve, reject) => { img.onload = resolve; img.onerror = () => reject(new Error('Could not read image')); img.src = url; });
      return img;
    } finally { URL.revokeObjectURL(url); }
  }

  function blobToDataUrl(blob) {
    return new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(r.result);
      r.onerror = () => reject(r.error || new Error('Could not read file'));
      r.readAsDataURL(blob);
    });
  }

  function dataUrlToBlob(dataUrl) {
    const [head, b64] = String(dataUrl).split(',');
    const mime = (/data:([^;]+)/.exec(head) || [])[1] || 'application/octet-stream';
    const bin = atob(b64 || '');
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
    return new Blob([bytes], { type: mime });
  }

  // Shrink an image Blob/File until it fits the size budget: first lower the
  // quality (binary search), then reduce the longest side, down to MIN_SIDE.
  async function compressImageBlob(source, opts) {
    const target = (opts && opts.targetBytes) || TARGET_BYTES;
    const bmp = await decodeImage(source);
    const w0 = bmp.naturalWidth || bmp.width;
    const h0 = bmp.naturalHeight || bmp.height;
    const mime = (await supportsWebp()) ? 'image/webp' : 'image/jpeg';
    let side = Math.min(MAX_SIDE, Math.max(w0, h0));
    let smallest = null;
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { alpha: false });
    for (;;) {
      const scale = Math.min(1, side / Math.max(w0, h0));
      canvas.width = Math.max(1, Math.round(w0 * scale));
      canvas.height = Math.max(1, Math.round(h0 * scale));
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);

      let lo = 0.3; let hi = 0.8; let found = null;
      const high = await canvasToBlob(canvas, mime, hi);
      if (high.size <= target) {
        found = high;
      } else {
        const low = await canvasToBlob(canvas, mime, lo);
        if (low.size <= target) {
          found = low;
          for (let i = 0; i < 4; i += 1) {
            const mid = (lo + hi) / 2;
            const b = await canvasToBlob(canvas, mime, mid);
            if (b.size <= target) { found = b; lo = mid; } else { hi = mid; }
          }
        } else if (!smallest || low.size < smallest.blob.size) {
          smallest = { blob: low, width: canvas.width, height: canvas.height };
        }
      }
      if (found) return { blob: found, mime, width: canvas.width, height: canvas.height };
      if (side <= MIN_SIDE) break;
      side = Math.max(MIN_SIDE, Math.round(side * 0.82));
    }
    if (bmp.close) bmp.close();
    return { blob: smallest.blob, mime, width: smallest.width, height: smallest.height };
  }

  function extFor(mime) {
    if (mime === 'image/webp') return 'webp';
    if (mime === 'application/pdf') return 'pdf';
    return 'jpg';
  }
  function baseName(name) { return String(name || 'receipt').replace(/\.[^.]+$/, ''); }

  async function imageAttachmentFromBlob(blob, name, id) {
    const out = await compressImageBlob(blob);
    return {
      id: id || newUid(),
      name: `${baseName(name)}.${extFor(out.mime)}`,
      mime: out.mime,
      size: out.blob.size,
      dataUrl: await blobToDataUrl(out.blob),
      compressed: true
    };
  }

  // Turns whatever the user picked (photo or PDF) into one or more compressed
  // attachments that are cheap to store. Large PDFs become page images.
  async function compressFile(file) {
    const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name || '');
    if (!isPdf) return [await imageAttachmentFromBlob(file, file.name)];
    const dataUrl = await blobToDataUrl(file);
    return compressPdfAttachment({ id: newUid(), name: file.name, mime: 'application/pdf', size: file.size, dataUrl });
  }

  async function compressPdfAttachment(att) {
    const { legacyId, ...plain } = att;
    if (att.size <= PDF_KEEP_BYTES) return [{ ...plain, compressed: true }];
    let pages = [];
    try { pages = host && host.renderPdfPages ? await host.renderPdfPages(att, PDF_MAX_PAGES) : []; } catch (_) { pages = []; }
    if (pages.length) {
      const out = [];
      for (let i = 0; i < pages.length; i += 1) {
        const id = att.legacyId ? hashUid(`${att.legacyId}|p${i}`) : newUid();
        out.push(await imageAttachmentFromBlob(dataUrlToBlob(pages[i].dataUrl), `${baseName(att.name)}-page-${i + 1}`, id));
      }
      return out;
    }
    if (att.size <= PDF_FALLBACK_MAX_BYTES) return [{ ...plain, compressed: true }];
    throw new Error(`${att.name} is a large PDF this phone could not shrink. Please photograph the bill instead.`);
  }

  // Legacy / not-yet-compressed attachment -> compressed attachment(s)
  async function ensureCompressed(att) {
    if (att.compressed || att.path || !att.dataUrl) return [att];
    if (att.mime === 'application/pdf') return compressPdfAttachment({ ...att, legacyId: att.id });
    const alreadySmall = att.size && att.size <= TARGET_BYTES * 1.25 && (att.mime === 'image/jpeg' || att.mime === 'image/webp');
    if (alreadySmall) return [{ ...att, compressed: true }];
    const out = await imageAttachmentFromBlob(dataUrlToBlob(att.dataUrl), att.name, att.id);
    return [out];
  }

  // -------------------------------------------------------------------------
  // Error helpers
  // -------------------------------------------------------------------------
  function errText(e) { return String((e && (e.message || e.error_description || e.msg)) || e || 'Unknown error'); }
  function isNetworkErr(e) {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
    if (e instanceof TypeError) return true;
    return /failed to fetch|networkerror|network request failed|load failed|timeout|timed out|fetch|ECONN|offline/i.test(errText(e)) && !/row-level|policy/i.test(errText(e));
  }
  function isPermissionErr(e) {
    return (e && (e.code === '42501' || e.statusCode === '403' || e.status === 403)) || /row-level security|violates row|policy|not authorized|permission denied/i.test(errText(e));
  }
  function isAuthErr(e) { return /jwt|refresh token|not authenticated|invalid token/i.test(errText(e)); }

  // -------------------------------------------------------------------------
  // Local helpers (via host adapter)
  // -------------------------------------------------------------------------
  async function getMeta(key) { return host.dbGet('meta', key); }
  async function putMeta(obj) { return host.dbPut('meta', obj); }

  async function refreshPending() {
    const items = await host.dbGetAll('outbox');
    setStatus({ pending: items.length, errors: items.filter((i) => i.error).length });
    return items;
  }

  async function putOutbox(kind, uid, extra) {
    if (!enabled || !host || !uid) return;
    const key = `${kind}:${uid}`;
    const prev = await host.dbGet('outbox', key);
    const paths = Array.from(new Set([...(prev && prev.paths || []), ...((extra && extra.paths) || [])]));
    await host.dbPut('outbox', {
      key, kind, uid, ts: Date.now() + Math.random(),
      deleted: !!((extra && extra.deleted) || (prev && prev.deleted && !(extra && extra.undelete))),
      withdraw: !!((extra && extra.withdraw) || (prev && prev.withdraw && !(extra && extra.undelete))),
      paths, attempts: 0, error: ''
    });
    await refreshPending();
    scheduleSync(1500);
  }

  function ownerUserId() { return status.userId || null; }

  // -------------------------------------------------------------------------
  // Session / auth
  // -------------------------------------------------------------------------
  function client() {
    if (!sb) {
      sb = window.supabase.createClient(cfg.url, cfg.anonKey, {
        auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storageKey: 'wofl-petty-cash-auth' }
      });
      sb.auth.onAuthStateChange((event, session) => {
        if (event === 'SIGNED_OUT') setStatus({ signedIn: false, approved: false, phase: 'signed-out', email: '' });
        if (session && session.user) setStatus({ signedIn: true, userId: session.user.id, email: session.user.email || '' });
      });
    }
    return sb;
  }

  // Reads the saved session straight from storage so the app can open
  // offline (supabase-js would try to refresh an expired token and fail).
  function storedSession() {
    try {
      const raw = localStorage.getItem('wofl-petty-cash-auth');
      const s = raw && JSON.parse(raw);
      return s && s.user && s.user.id ? s : null;
    } catch (_) { return null; }
  }

  function loginId(input) {
    const v = String(input || '').trim();
    if (cfg.loginDomain && v && !v.includes('@')) return `${v.toLowerCase()}@${cfg.loginDomain}`;
    return v;
  }

  async function signIn(idText, password) {
    const { data, error } = await client().auth.signInWithPassword({ email: loginId(idText), password });
    if (error) throw error;
    setStatus({ signedIn: true, approved: false, userId: data.user.id, email: data.user.email || '' });
    return data.user;
  }

  async function signUp(idText, password, inviteCode) {
    const { data, error } = await client().auth.signUp({
      email: loginId(idText), password, options: { data: { invite_code: String(inviteCode || '').trim() } }
    });
    if (error) throw error;
    if (!data.session) return { needsConfirmation: true };
    setStatus({ signedIn: true, approved: false, userId: data.user.id, email: data.user.email || '' });
    return { needsConfirmation: false };
  }

  // The emailed link opens in a browser. Inside the Android app the page address
  // (appassets.wofl.local) only exists in the app, so the public web address is used.
  function recoveryBaseUrl() {
    const inApp = !!window.Android || (window.location && window.location.hostname === 'appassets.wofl.local');
    if (!inApp) return `${window.location.origin}${window.location.pathname}`;
    const web = String(cfg.webAppUrl || '').trim();
    if (!web) throw new Error('Password reset from the app needs webAppUrl to be set in config.js.');
    return web;
  }

  async function resetPassword(idText) {
    const email = loginId(idText);
    if (!email || !email.includes('@')) throw new Error('Enter the email address for your account first.');
    const redirectTo = new URL(recoveryBaseUrl());
    redirectTo.searchParams.set('password_recovery', '1');
    const { error } = await client().auth.resetPasswordForEmail(email, {
      redirectTo: redirectTo.toString()
    });
    if (error) throw error;
  }

  async function processRecoveryRedirect() {
    const url = new URL(window.location.href);
    const hash = new URLSearchParams(url.hash.replace(/^#/, ''));
    const type = hash.get('type') || url.searchParams.get('type');
    if (type !== 'recovery' && !url.searchParams.has('password_recovery')) return { active: false };
    const recoveryError = hash.get('error_description') || url.searchParams.get('error_description');
    if (recoveryError) {
      window.history.replaceState({}, document.title, url.pathname);
      return { active: true, error: recoveryError };
    }
    try {
      let result;
      if (hash.get('access_token') && hash.get('refresh_token')) {
        result = await client().auth.setSession({
          access_token: hash.get('access_token'), refresh_token: hash.get('refresh_token')
        });
      } else if (url.searchParams.get('token_hash')) {
        result = await client().auth.verifyOtp({
          token_hash: url.searchParams.get('token_hash'), type: 'recovery'
        });
      } else if (url.searchParams.get('code')) {
        result = await client().auth.exchangeCodeForSession(url.searchParams.get('code'));
      } else {
        throw new Error('The password reset link is incomplete. Request a new link and try again.');
      }
      if (result.error) throw result.error;
      window.history.replaceState({}, document.title, url.pathname);
      return { active: true };
    } catch (error) {
      window.history.replaceState({}, document.title, url.pathname);
      return { active: true, error: errText(error) };
    }
  }

  async function updatePassword(password) {
    const { error } = await client().auth.updateUser({ password });
    if (error) throw error;
  }

  async function signOut() {
    clearTimeout(syncTimer);
    try { await client().auth.signOut(); } catch (_) { /* local sign-out below still applies */ }
    try { localStorage.removeItem('wofl-petty-cash-auth'); } catch (_) { /* ignore */ }
    setStatus({ signedIn: false, userId: null, approved: false, email: '', phase: 'signed-out' });
  }

  // Called once a session exists, before the app shows data.
  // Returns 'ok' | 'replaced' (this phone held another account's data and the
  // user agreed to replace it) | 'cancelled'.
  async function adoptPhone(opts) {
    const s = storedSession();
    const uid = (s && s.user.id) || status.userId;
    if (!uid) return 'ok';
    setStatus({ userId: uid, email: (s && s.user.email) || status.email, signedIn: true });
    const owner = await getMeta('owner');
    if (owner && owner.userId && owner.userId !== uid) {
      const waiting = (await host.dbGetAll('outbox')).length;
      const ok = opts && opts.confirmReplace ? await opts.confirmReplace(waiting) : false;
      if (!ok) { await signOut(); return 'cancelled'; }
      await host.wipeLocal();
      await putMeta({ key: 'owner', userId: uid });
      await putMeta({ key: 'cursors' });
      await putMeta({ key: 'legacy', done: true, finishedAt: new Date().toISOString() });
      return 'replaced';
    }
    if (!owner) await putMeta({ key: 'owner', userId: uid });
    const savedAccess = await getMeta('approved');
    if (savedAccess && savedAccess.userId === uid && savedAccess.approved) {
      setStatus({ approved: true, isAdmin: !!savedAccess.isAdmin });
    }
    await assignLegacyIds();
    return 'ok';
  }

  // -------------------------------------------------------------------------
  // Legacy adoption: stable ids for everything that existed before cloud
  // -------------------------------------------------------------------------
  async function assignLegacyIds() {
    const legacy = await getMeta('legacy');
    const employees = await host.dbGetAll('employees');
    const usedEmp = new Set();
    for (const e of employees) {
      if (!e.uid) {
        let uid = hashUid(['e', e.name, e.role || '', e.createdAt || ''].join('|'));
        while (usedEmp.has(uid)) uid = hashUid(`${uid}+`);
        e.uid = uid;
        await host.dbPut('employees', e);
      }
      usedEmp.add(e.uid);
    }
    const empByLocalId = new Map(employees.map((e) => [e.id, e]));
    const txns = await host.dbGetAll('transactions');
    const usedTxn = new Set();
    for (const t of txns) {
      let changed = false;
      if (!t.uid) {
        let uid = hashUid(['t', t.type, t.amount, t.date, t.createdAt || '', t.notes || '', t.recordedBy || ''].join('|'));
        while (usedTxn.has(uid)) uid = hashUid(`${uid}+${t.id}`);
        t.uid = uid; changed = true;
      }
      usedTxn.add(t.uid);
      if (t.employeeId && !t.employeeUid && empByLocalId.get(t.employeeId)) { t.employeeUid = empByLocalId.get(t.employeeId).uid; changed = true; }
      if (t.sourceEmployeeId && !t.sourceEmployeeUid && empByLocalId.get(t.sourceEmployeeId)) { t.sourceEmployeeUid = empByLocalId.get(t.sourceEmployeeId).uid; changed = true; }
      if (Array.isArray(t.attachments)) {
        t.attachments.forEach((a, i) => {
          if (!a.id) { a.id = hashUid(['a', t.uid, i, a.name || '', a.size || ''].join('|')); changed = true; }
        });
      }
      if (changed) await host.dbPut('transactions', t);
    }
    if (!(legacy && legacy.done)) {
      // First time on this phone: queue everything that already exists.
      for (const e of employees) await putOutboxNoSchedule('emp', e.uid);
      for (const t of txns) await putOutboxNoSchedule('txn', t.uid);
      const profile = await host.dbGet('profile', 'self');
      if (profile || employees.length || txns.length) await putOutboxNoSchedule('settings', 'self');
      const nothing = !(profile || employees.length || txns.length);
      await putMeta({ key: 'legacy', done: true, queuedAt: new Date().toISOString(), entries: txns.length, employees: employees.length, ...(nothing ? { finishedAt: new Date().toISOString() } : {}) });
    }
    await refreshPending();
  }

  async function putOutboxNoSchedule(kind, uid) {
    const key = `${kind}:${uid}`;
    const prev = await host.dbGet('outbox', key);
    if (prev) return;
    await host.dbPut('outbox', { key, kind, uid, ts: Date.now() + Math.random(), deleted: false, paths: [], attempts: 0, error: '' });
  }

  // -------------------------------------------------------------------------
  // Queue API used by app.js
  // -------------------------------------------------------------------------
  const queueTxn = (t, opts) => putOutbox('txn', t.uid, { paths: opts && opts.removedPaths, undelete: true });
  // An entry the administrator never approved has nothing to delete on the server; its
  // approval request must be closed instead, or the entry comes back on the next sync.
  const neverApproved = (t) => !!(t.approvalIsNew && ['pending', 'needs_changes', 'rejected'].includes(t.approvalStatus));
  const queueTxnDelete = (t) => putOutbox('txn', t.uid, {
    deleted: true, withdraw: neverApproved(t), paths: (t.attachments || []).filter((a) => a.path).map((a) => a.path)
  });
  const queueClaim = (claim) => putOutbox('claim', claim.uid, { undelete: true });
  const queueClaimDelete = (claim) => putOutbox('claim', claim.uid, {
    deleted: true, paths: (claim.attachments || []).filter((a) => a.path).map((a) => a.path)
  });
  async function hasAccountLink(employeeUid) {
    if (!status.isAdmin || navigator.onLine === false) return null;
    const { data, error } = await client().from('employee_account_links').select('employee_uid').eq('employee_uid', employeeUid);
    return error ? null : data.length > 0;
  }
  const queueEmp = (e) => putOutbox('emp', e.uid, { undelete: true });
  const queueEmpDelete = (e) => putOutbox('emp', e.uid, { deleted: true });
  const queueSettings = () => putOutbox('settings', 'self', { undelete: true });
  async function incomingTransfers() {
    if (!status.userId) return [];
    const { data, error } = await client().from('cash_transfer_requests')
      .select('id,sender_user_id,sender_uid,receiver_uid,details,created_at')
      .eq('receiver_user_id', status.userId).eq('status', 'pending').order('created_at');
    if (error) throw error;
    return data || [];
  }
  async function decideCashTransfer(requestId, accept) {
    const { error } = await client().rpc('decide_cash_transfer', {
      p_request_id: requestId, p_accept: accept,
      p_reason: accept ? null : 'Recipient declined the transfer'
    });
    if (error) throw error;
  }
  async function queueEverything() {
    if (!enabled) return;
    await assignLegacyIds();
    for (const e of await host.dbGetAll('employees')) await putOutboxNoSchedule('emp', e.uid);
    for (const t of await host.dbGetAll('transactions')) await putOutboxNoSchedule('txn', t.uid);
    for (const claim of await host.dbGetAll('reimbursements')) {
      if (claim.uid && ['queued', 'submitted'].includes(claim.status)) await putOutboxNoSchedule('claim', claim.uid);
    }
    await putOutboxNoSchedule('settings', 'self');
    await refreshPending();
    scheduleSync(500);
  }

  // -------------------------------------------------------------------------
  // Push
  // -------------------------------------------------------------------------
  function txnRow(t, userId) {
    const row = {
      user_id: userId, uid: t.uid, type: t.type, amount: t.amount, txn_date: t.date, notes: t.notes || '',
      category: t.category || null, subcategory: t.subcategory || null,
      employee_uid: t.employeeUid || null, employee_name: t.employeeName || null,
      source: t.source || null, source_employee_uid: t.sourceEmployeeUid || null, source_employee_name: t.sourceEmployeeName || null,
      vendor_id: t.vendorId || null, vendor: t.vendor || null, invoice_number: t.invoiceNumber || null,
      vat_amount: t.vatAmount === null || t.vatAmount === undefined ? null : Number(t.vatAmount),
      vendor_trn: t.vendorTrn || null,
      line_items: t.lineItems || [],
      recorded_by: t.recordedBy || null, created_at: t.createdAt || new Date().toISOString(),
      attachments: (t.attachments || []).filter((a) => a.path).map((a) => {
        const o = { id: a.id, name: a.name, mime: a.mime, size: a.size, path: a.path };
        if (a.archived) o.archived = true;
        return o;
      }),
      deleted_at: null
    };
    return row;
  }

  async function removeFiles(paths) {
    const list = (paths || []).filter(Boolean);
    if (!list.length) return;
    const { error } = await client().storage.from(BUCKET).remove(list);
    if (error) throw error;
  }

  async function uploadAttachment(userId, txnUid, att) {
    const blob = dataUrlToBlob(att.dataUrl);
    const path = `${userId}/${txnUid}/${att.id}.${extFor(att.mime)}`;
    const storage = client().storage.from(BUCKET);
    const { error } = await storage.upload(path, blob, { contentType: att.mime, upsert: false, cacheControl: '31536000' });
    if (error) {
      const { data: existing, error: readError } = await storage.download(path);
      if (readError || !existing) throw error;
    }
    return path;
  }

  async function processTxn(item, userId, progress) {
    let rec = await host.dbGetByUid('transactions', item.uid);
    if (!rec) {
      if (item.deleted) {
        if (item.withdraw) {
          const { error: withdrawError } = await client().rpc('withdraw_change_request', { p_uid: item.uid });
          if (withdrawError) throw withdrawError;
        }
        const { error: cancelError } = await client().rpc('cancel_cash_transfer', { p_sender_uid: item.uid });
        if (cancelError) throw cancelError;
        const { error } = await client().from('transactions').update({ deleted_at: new Date().toISOString(), attachments: [] }).eq('user_id', userId).eq('uid', item.uid);
        if (error) throw error;
        const { data: held, error: heldError } = await client().from('change_requests').select('id').eq('user_id', userId).eq('uid', item.uid).eq('status', 'pending');
        if (heldError) throw heldError;
        if (!held.length) await removeFiles(item.paths);
      }

      return;
    }

    // 1) compress anything not yet compressed (legacy photos / big PDFs) and persist it
    const compressedList = [];
    let changed = false;
    for (const att of rec.attachments || []) {
      if (!att.path && att.dataUrl && !att.compressed && !att.uploadError) {
        try {
          const parts = await ensureCompressed(att);
          compressedList.push(...parts);
          changed = true;
        } catch (e) {
          compressedList.push({ ...att, uploadError: errText(e) });
          changed = true;
        }
      } else {
        compressedList.push(att);
      }
    }
    if (changed) {
      rec = await host.dbGetByUid('transactions', item.uid) || rec;
      rec.attachments = compressedList;
      await host.dbPut('transactions', rec);
    }

    // 2) upload every pending attachment; strip the local copy only after success
    const uploaded = new Map();
    for (const att of rec.attachments || []) {
      if (att.path || !att.dataUrl || att.uploadError || att.archived) continue;
      try {
        const path = await uploadAttachment(userId, rec.uid, att);
        uploaded.set(att.id, { path, size: att.size, mime: att.mime, name: att.name });
        if (progress) progress.receipt();
      } catch (e) {
        if (isNetworkErr(e) || isPermissionErr(e) || isAuthErr(e)) throw e;
        uploaded.set(att.id, { error: errText(e) });
      }
    }
    if (uploaded.size) {
      const fresh = await host.dbGetByUid('transactions', item.uid);
      if (fresh) {
        fresh.attachments = (fresh.attachments || []).map((a) => {
          const u = uploaded.get(a.id);
          if (!u) return a;
          if (u.error) return { ...a, uploadError: u.error };
          const { dataUrl, compressed, uploadError, ...rest } = a;
          return { ...rest, path: u.path };
        });
        await host.dbPut('transactions', fresh);
        rec = fresh;
      }
    }

    // 3) the row itself
    const { error } = await client().from('transactions').upsert(txnRow(rec, userId), { onConflict: 'user_id,uid' });
    if (error) throw error;
    const { data: held, error: heldError } = await client().from('change_requests').select('id').eq('user_id', userId).eq('uid', rec.uid).eq('status', 'pending');
    if (heldError) throw heldError;
    if (!held.length) {
      if (rec.approvalStatus === 'pending') {
        delete rec.approvalStatus;
        delete rec.approvalIsNew;
        delete rec.approvalSnapshot;
        delete rec.approvalReason;
        await host.dbPut('transactions', rec);
      }
      await removeFiles(item.paths);
    }
  }

  async function processClaim(item, userId) {
    let claim = await host.dbGetByUid('reimbursements', item.uid);
    if (item.deleted) {
      const { data, error } = await client().rpc('cancel_reimbursement_claim', { p_uid: item.uid });
      if (error) throw error;
      if (data) await removeFiles(item.paths);
      if (claim) {
        claim.status = 'cancelled';
        if (data) claim.attachments = [];
        await host.dbPut('reimbursements', claim);
      }
      return;
    }
    if (!claim) return;
    const uploaded = new Map();
    for (const att of claim.attachments || []) {
      if (att.path) continue;
      if (!att.dataUrl) throw new Error(`Receipt "${att.name || 'file'}" is missing on this device. Restore a backup with the receipt and try again.`);
      const path = await uploadAttachment(userId, claim.uid, att);
      uploaded.set(att.id, { path, size: att.size, mime: att.mime, name: att.name });
    }
    if (uploaded.size) {
      const fresh = await host.dbGetByUid('reimbursements', item.uid) || claim;
      fresh.attachments = (fresh.attachments || []).map((att) => {
        const saved = uploaded.get(att.id);
        if (!saved) return att;
        const { dataUrl, compressed, uploadError, ...rest } = att;
        return { ...rest, ...saved };
      });
      await host.dbPut('reimbursements', fresh);
      claim = fresh;
    }
    const attachments = (claim.attachments || []).filter((att) => att.path).map((att) => ({
      id: att.id, name: att.name, mime: att.mime, size: att.size, path: att.path
    }));
    const { error } = await client().rpc('submit_reimbursement_claim', {
      p_uid: claim.uid, p_amount: claim.amount, p_expense_date: claim.expenseDate,
      p_category: claim.category, p_description: claim.description, p_attachments: attachments
    });
    if (error) throw error;
    claim.status = 'submitted';
    await host.dbPut('reimbursements', claim);
  }

  async function processEmp(item, userId) {
    const rec = await host.dbGetByUid('employees', item.uid);
    if (!rec) {
      if (item.deleted) {
        const { error } = await client().from('employees').update({ deleted_at: new Date().toISOString() }).eq('user_id', userId).eq('uid', item.uid);
        if (error) throw error;
      }
      return;
    }
    const { error } = await client().from('employees').upsert({
      user_id: userId, uid: rec.uid, name: rec.name, role: rec.role || '', created_at: rec.createdAt || new Date().toISOString(), deleted_at: null
    }, { onConflict: 'user_id,uid' });
    if (error) throw error;
  }

  async function processSettings(item, userId) {
    const profile = await host.dbGet('profile', 'self');
    const cats = await host.dbGet('settings', 'expenseCategories');
    // Only send what exists locally: an empty value must never blank out the cloud copy.
    const payload = { user_id: userId };
    if (profile) payload.profile = profile;
    if (cats && cats.categories) payload.categories = cats.categories;
    if (!profile && !(cats && cats.categories)) return;
    const { error } = await client().from('user_settings').upsert(payload, { onConflict: 'user_id' });
    if (error) throw error;
  }

  async function finishItem(item) {
    const cur = await host.dbGet('outbox', item.key);
    if (cur && cur.ts === item.ts) await host.dbDelete('outbox', item.key);
  }

  async function pushOutbox(userId, progress) {
    const items = (await host.dbGetAll('outbox')).sort((a, b) => a.ts - b.ts);
    // employees first so transfers always find their employee row
    items.sort((a, b) => (a.kind === 'emp' ? 0 : a.kind === 'settings' ? 1 : a.kind === 'txn' ? 2 : 3) - (b.kind === 'emp' ? 0 : b.kind === 'settings' ? 1 : b.kind === 'txn' ? 2 : 3) || a.ts - b.ts);
    for (const item of items) {
      try {
        if (item.kind === 'emp') await processEmp(item, userId);
        else if (item.kind === 'settings') await processSettings(item, userId);
        else if (item.kind === 'claim') await processClaim(item, userId);
        else await processTxn(item, userId, progress);
        await finishItem(item);
        await refreshPending(); // count goes down while uploading
        if (progress && item.kind === 'txn') progress.entry();
      } catch (e) {
        item.error = errText(e); item.attempts = (item.attempts || 0) + 1;
        await host.dbPut('outbox', item);
        await refreshPending();
        if (isNetworkErr(e) || isPermissionErr(e) || isAuthErr(e)) throw e;
      }
    }
  }

  // -------------------------------------------------------------------------
  // Pull
  // -------------------------------------------------------------------------
  function stripEmpty(o) {
    Object.keys(o).forEach((k) => { if (o[k] === null || o[k] === undefined) delete o[k]; });
    return o;
  }

  function localTxnFromRow(row, local, empByUid) {
    const localAtt = new Map(((local && local.attachments) || []).map((a) => [a.id, a]));
    const attachments = (row.attachments || []).map((a) => {
      const saved = localAtt.get(a.id);
      return saved && saved.dataUrl && !saved.path ? saved : a;
    });
    return stripEmpty({
      id: local && local.id, uid: row.uid, type: row.type, amount: Number(row.amount), date: row.txn_date, notes: row.notes,
      category: row.category, subcategory: row.subcategory,
      employeeId: row.employee_uid ? empByUid.get(row.employee_uid) : null, employeeUid: row.employee_uid, employeeName: row.employee_name,
      source: row.source, sourceEmployeeId: row.source_employee_uid ? empByUid.get(row.source_employee_uid) : null,
      sourceEmployeeUid: row.source_employee_uid, sourceEmployeeName: row.source_employee_name,
      vendorId: row.vendor_id, vendor: row.vendor, invoiceNumber: row.invoice_number, vatAmount: row.vat_amount === null ? null : Number(row.vat_amount),
      vendorTrn: row.vendor_trn, lineItems: row.line_items || [],
      recordedBy: row.recorded_by, createdAt: row.created_at, deletedAt: row.deleted_at, attachments
    });
  }

  function localMatchesRow(local, row, empByUid) {
    if (!local || !row) return false;
    const mapped = localTxnFromRow(row, local, empByUid);
    const fields = ['uid', 'type', 'amount', 'date', 'notes', 'category', 'subcategory', 'employeeUid', 'employeeName',
      'source', 'sourceEmployeeUid', 'sourceEmployeeName', 'vendorId', 'vendor', 'invoiceNumber', 'vatAmount', 'vendorTrn',
      'recordedBy', 'deletedAt', 'transferStatus', 'transferReason'];
    if (!fields.every((field) => (local[field] || null) === (mapped[field] || null))) return false;
    const ids = (items) => (items || []).map((item) => item.id).sort().join(',');
    return ids(local.attachments) === ids(mapped.attachments);
  }

  // Inactive categories stay on old entries but are not offered for new ones.
  async function saveCompanyCategories(published) {
    if (!published) return false;
    const categories = published.filter((c) => !c.inactive);
    const saved = await host.dbGet('settings', 'expenseCategories');
    if (JSON.stringify(saved && saved.categories) === JSON.stringify(categories)) return false;
    await host.dbPut('settings', { id: 'expenseCategories', categories });
    return true;
  }

  // Staff phones follow the team and categories that the admin published.
  async function pullCompany(teamOnly) {
    const { data, error } = await client().rpc('published_company_settings');
    if (error) throw error;
    if (!data) return false;
    const seen = await getMeta('company');
    const registeredSig = (data.team || []).filter((m) => m.registered).map((m) => m.uid).sort().join(',');
    const companyAt = `${data.updated_at}|${registeredSig}|ids3`; // suffix forces one refresh
    if (seen && seen.at === companyAt) {
      if (teamOnly) return false;
      const savedPolicies = await host.dbGet('settings', 'companyPolicies');
      const policies = {
        receiptRequired: !!(data.policies && data.policies.receipt_required),
        categoryMonthlyLimits: data.policies && data.policies.category_monthly_limits || {},
        floatLimits: {}
      };
      const changed = !savedPolicies || JSON.stringify(savedPolicies.value) !== JSON.stringify(policies);
      await host.dbPut('settings', {
        id: 'companyPolicies',
        value: policies
      });
      return (await saveCompanyCategories(data.categories)) || changed;
    }
    const local = await host.dbGetAll('employees');
    const same = (a, b) => a.uid === b.uid || a.name.trim().toLowerCase() === b.name.trim().toLowerCase();
    // The admin's phone keeps its own list and only gains the registered members.
    for (const m of data.team.filter((x) => !teamOnly || x.registered)) {
      const old = local.find((e) => e.companyUid === m.uid || e.uid === m.uid) || local.find((e) => !e.companyUid && same(e, m));
      await host.dbPut('employees', stripEmpty({
        createdAt: new Date().toISOString(), ...old, uid: old ? old.uid : m.uid, name: m.name,
        role: m.role || '', floatLimit: Number.isFinite(Number(m.float_limit)) ? Number(m.float_limit) : null, company: true, companyUid: m.uid, registered: !!m.registered,
        ...(teamOnly && !old && { directory: true })
      }));
    }
    const used = await host.dbGetAll('transactions');
    for (const e of local) {
      if (data.team.some((m) => e.companyUid === m.uid || (!e.companyUid && same(e, m)))) continue;
      const inUse = used.some((t) => t.employeeId === e.id || t.sourceEmployeeId === e.id);
      if (!inUse && (!teamOnly || e.directory)) await host.dbDelete('employees', e.id);
      else if (e.registered) await host.dbPut('employees', { ...e, registered: false });
    }
    if (teamOnly) {
      await putMeta({ key: 'company', at: companyAt });
      return true;
    }
    await saveCompanyCategories(data.categories);
    await host.dbPut('settings', {
      id: 'companyPolicies',
      value: {
        receiptRequired: !!(data.policies && data.policies.receipt_required),
        categoryMonthlyLimits: data.policies && data.policies.category_monthly_limits || {},
        floatLimits: {}
      }
    });
    await putMeta({ key: 'company', at: companyAt });
    return true;
  }

  async function pullVendors() {
    const { data, error } = await client().from('vendors').select('id,name,vendor_trn,not_vat').eq('active', true).eq('credit', false).order('name');
    if (error) throw error;
    const vendors = (data || []).map((vendor) => ({
      id: vendor.id, name: vendor.name, vendorTrn: vendor.vendor_trn || '', notVat: !!vendor.not_vat
    }));
    const saved = await host.dbGet('settings', 'companyVendors');
    if (JSON.stringify(saved && saved.vendors || []) === JSON.stringify(vendors)) return false;
    await host.dbPut('settings', { id: 'companyVendors', vendors });
    return true;
  }

  async function pullVendorRequests() {
    const { data, error } = await client().from('vendor_requests')
      .select('id,requested_name,requested_trn,status,decision_action,decision_reason,approved_vendor_id,approved_name,approved_trn,created_at,decided_at')
      .order('created_at', { ascending: false }).limit(50);
    if (error) throw error;
    const requests = (data || []).map((request) => ({
      id: request.id, requestedName: request.requested_name, requestedTrn: request.requested_trn,
      status: request.status, decisionAction: request.decision_action, decisionReason: request.decision_reason,
      approvedVendorId: request.approved_vendor_id, approvedName: request.approved_name,
      approvedTrn: request.approved_trn, createdAt: request.created_at, decidedAt: request.decided_at
    }));
    const saved = await host.dbGet('settings', 'vendorRequests');
    if (JSON.stringify(saved && saved.requests || []) === JSON.stringify(requests)) return false;
    await host.dbPut('settings', { id: 'vendorRequests', requests });
    return true;
  }

  async function requestVendor(name, vendorTrn) {
    const { data, error } = await client().rpc('submit_vendor_request', {
      p_name: name, p_vendor_trn: vendorTrn
    });
    if (error) throw error;
    return data;
  }

  // The database nets out transfers between app accounts, so the totals agree with
  // the month-close balance and the admin screens.
  async function companyTotals() {
    const { data, error } = await client().rpc('admin_ledger_totals');
    if (error) throw error;
    return {
      received: Number(data && data.received || 0),
      expense: Number(data && data.expenses || 0),
      transfer: Number(data && data.transferred || 0),
      unconfirmed: Number(data && data.unconfirmed || 0)
    };
  }

  async function pullAll(userId) {
    const cursors = (await getMeta('cursors')) || { key: 'cursors' };
    const pending = new Set((await host.dbGetAll('outbox')).map((i) => i.key));
    let touched = false;

    // settings (profile + categories)
    {
      const { data, error } = await client().from('user_settings').select('profile,categories,updated_at').eq('user_id', userId).maybeSingle();
      if (error) throw error;
      if (data && (!cursors.settings || data.updated_at > cursors.settings) && !pending.has('settings:self')) {
        if (data.profile) await host.dbPut('profile', data.profile);
        if (data.categories) await host.dbPut('settings', { id: 'expenseCategories', categories: data.categories });
        touched = true;
      }
      if (data) cursors.settings = data.updated_at;
    }

    // employees
    let employeesFrom = since(cursors.employees);
    for (;;) {
      let q = client().from('employees').select('*').eq('user_id', userId).order('updated_at', { ascending: true }).limit(PAGE_SIZE);
      if (employeesFrom) q = q.gte('updated_at', employeesFrom);
      const { data, error } = await q;
      if (error) throw error;
      for (const r of data) {
        const local = await host.dbGetByUid('employees', r.uid);
        if (!pending.has(`emp:${r.uid}`)) {
          if (r.deleted_at) { if (local) await host.dbDelete('employees', local.id); }
          else { await host.dbPut('employees', stripEmpty({ id: local && local.id, uid: r.uid, name: r.name, role: r.role || '', createdAt: r.created_at,
            company: local && local.company, companyUid: local && local.companyUid, registered: local && local.registered })); }
          touched = true;
        }
        cursors.employees = employeesFrom = r.updated_at;
      }
      if (data.length < PAGE_SIZE) break;
    }

    // transactions
    const people = await host.dbGetAll('employees');
    const empByUid = new Map([...people.filter((e) => e.companyUid).map((e) => [e.companyUid, e.id]), ...people.map((e) => [e.uid, e.id])]);
    let transactionsFrom = since(cursors.transactions);
    for (;;) {
      let q = client().from('transactions').select('*').eq('user_id', userId).order('updated_at', { ascending: true }).limit(PAGE_SIZE);
      if (transactionsFrom) q = q.gte('updated_at', transactionsFrom);
      const { data, error } = await q;
      if (error) throw error;
      for (const r of data) {
        const local = await host.dbGetByUid('transactions', r.uid);
        if (!pending.has(`txn:${r.uid}`)) {
          if (r.deleted_at) { if (local) await host.dbDelete('transactions', local.id); }
          else await host.dbPut('transactions', localTxnFromRow(r, local, empByUid));
          touched = true;
        }
        cursors.transactions = transactionsFrom = r.updated_at;
      }
      if (data.length < PAGE_SIZE) break;
    }

    // Keep approval state on the local entry so staff can see decisions even
    // when the transaction itself did not change (for example, a rejection).
    const latestRequests = new Map();
    for (let from = 0; ; from += 1000) {
      const { data, error } = await client().from('change_requests')
        .select('*')
        .eq('user_id', userId).order('id', { ascending: false }).range(from, from + 999);
      if (error) throw error;
      for (const request of data) {
        if (!latestRequests.has(request.uid)) latestRequests.set(request.uid, request);
      }
      if (data.length < 1000) break;
    }
    for (const request of latestRequests.values()) {
      if (pending.has(`txn:${request.uid}`)) continue;
      if (request.dismissed_at) continue; // deleted or withdrawn by its owner
      const local = await host.dbGetByUid('transactions', request.uid);
      if (request.status === 'approved' && request.new_row.deleted_at) {
        if (local) await host.dbDelete('transactions', local.id);
        continue;
      }

      const pendingDelete = request.status === 'pending' && request.new_row.deleted_at && request.old_row;
      let source = pendingDelete || (request.status === 'rejected' && request.old_row) ? request.old_row : request.new_row;
      let applySource = !local;
      if (local && request.status === 'pending' && request.old_row && localMatchesRow(local, request.old_row, empByUid)) applySource = true;
      if (local && request.status === 'approved' && request.old_row && localMatchesRow(local, request.old_row, empByUid)) applySource = true;
      if (local && request.status === 'rejected' && request.new_row && localMatchesRow(local, request.new_row, empByUid) && request.old_row) {
        source = request.old_row;
        applySource = true;
      }
      if (!source) continue;
      const record = applySource ? localTxnFromRow(source, local, empByUid) : { ...local };
      record.approvalStatus = request.status;
      record.approvalIsNew = !request.old_row;
      if (pendingDelete) record.approvalAction = 'delete';
      else delete record.approvalAction;
      if (request.decision_reason) record.approvalReason = request.decision_reason;
      else delete record.approvalReason;
      if (request.status === 'approved' && request.corrections && request.corrections.length) record.corrections = request.corrections;
      else delete record.corrections;
      if (['pending', 'needs_changes'].includes(request.status) && request.old_row) {
        record.approvalSnapshot = localTxnFromRow(request.old_row, local, empByUid);
      } else delete record.approvalSnapshot;
      if (local && local.id) record.id = local.id;
      const metadataChanged = !local || local.approvalStatus !== record.approvalStatus ||
        local.approvalIsNew !== record.approvalIsNew || local.approvalAction !== record.approvalAction ||
        local.approvalReason !== record.approvalReason || JSON.stringify(local.corrections) !== JSON.stringify(record.corrections) ||
        (['pending', 'needs_changes'].includes(request.status) && request.old_row && !localMatchesRow(local.approvalSnapshot, request.old_row, empByUid));
      const contentChanged = applySource && !localMatchesRow(local, source, empByUid);
      if (!metadataChanged && !contentChanged) continue;
      await host.dbPut('transactions', record);
      touched = true;
    }

    // Claims are small records, so fetch all pages to keep approval and payment
    // status current even when an older claim changes after a newer one.
    for (let from = 0; ; from += PAGE_SIZE) {
      const { data, error } = await client().from('reimbursement_claims').select('*')
        .eq('claimant_user_id', userId).order('id', { ascending: true }).range(from, from + PAGE_SIZE - 1);
      if (error) throw error;
      for (const row of data) {
        if (pending.has(`claim:${row.uid}`)) continue;
        const local = await host.dbGetByUid('reimbursements', row.uid);
        if (local && local.updatedAt === row.updated_at) continue;
        const localAtt = new Map(((local && local.attachments) || []).map((att) => [att.id, att]));
        const attachments = (row.attachments || []).map((att) => {
          const saved = localAtt.get(att.id);
          return saved && saved.dataUrl && !saved.path ? saved : att;
        });
        await host.dbPut('reimbursements', stripEmpty({
          id: local && local.id, uid: row.uid, amount: Number(row.amount), expenseDate: row.expense_date,
          category: row.category, description: row.description, attachments, status: row.status,
          createdAt: row.created_at, updatedAt: row.updated_at, decisionReason: row.decision_reason,
          paymentReference: row.payment_reference, paidAt: row.paid_at
        }));
        touched = true;
      }
      if (data.length < PAGE_SIZE) break;
    }

    for (let from = 0; ; from += 1000) {
      const { data, error } = await client().from('cash_transfer_requests')
        .select('sender_uid,status,decision_reason')
        .eq('sender_user_id', userId).order('id', { ascending: false }).range(from, from + 999);
      if (error) throw error;
      for (const request of data) {
        const local = await host.dbGetByUid('transactions', request.sender_uid);
        if (!local || pending.has(`txn:${request.sender_uid}`)) continue;
        const reason = request.decision_reason || null;
        if (local.transferStatus === request.status && (local.transferReason || null) === reason) continue;
        local.transferStatus = request.status;
        if (reason) local.transferReason = reason;
        else delete local.transferReason;
        await host.dbPut('transactions', local);
        touched = true;
      }
      if (data.length < 1000) break;
    }

    await putMeta(cursors);
    if (await pullCompany(status.isAdmin)) touched = true;
    if (await pullVendors()) touched = true;
    if (await pullVendorRequests()) touched = true;
    const { data: floatLimit, error: floatError } = await client().rpc('current_user_float_limit');
    if (floatError) throw floatError;
    const savedFloatLimit = await host.dbGet('settings', 'accountFloatLimit');
    const nextFloatLimit = floatLimit === null || floatLimit === undefined ? null : Number(floatLimit);
    if ((savedFloatLimit && savedFloatLimit.value !== nextFloatLimit) || (!savedFloatLimit && nextFloatLimit !== null)) {
      await host.dbPut('settings', { id: 'accountFloatLimit', value: nextFloatLimit });
      touched = true;
    }
    return touched;
  }

  // -------------------------------------------------------------------------
  // Sync orchestration
  // -------------------------------------------------------------------------
  async function checkApproved(userId) {
    const { data, error } = await client().from('profiles').select('approved,is_admin,approval_status,approval_reason').eq('user_id', userId).maybeSingle();
    if (error) throw error;
    return { approved: !!(data && data.approved), isAdmin: !!(data && data.is_admin), exists: !!data,
      approvalStatus: data && data.approval_status, approvalReason: data && data.approval_reason };
  }

  function scheduleSync(ms) {
    if (!enabled || !started) return;
    clearTimeout(syncTimer);
    syncTimer = setTimeout(() => { syncNow().catch(() => {}); }, ms);
  }

  async function syncNow(opts) {
    if (!enabled || !host) return;
    if (!status.signedIn) return;
    if (syncing) { syncAgain = true; return; }
    if (navigator.onLine === false) { await refreshPending(); setStatus({ phase: 'offline', message: 'Offline — changes are saved on this phone and will upload automatically.' }); return; }
    syncing = true;
    const userId = ownerUserId();
    try {
      setStatus({ phase: 'syncing', message: '' });
      const access = await checkApproved(userId);
      setStatus({ isAdmin: access.isAdmin, approved: access.approved, approvalStatus: access.approvalStatus, approvalReason: access.approvalReason });
      await putMeta({ key: 'approved', userId, approved: access.approved, isAdmin: access.isAdmin });
      if (!access.approved) {
        await refreshPending();
        const message = access.approvalStatus === 'rejected'
          ? `Your account request was rejected${access.approvalReason ? `: ${access.approvalReason}` : ''}. Contact your administrator if you think this is an error.`
          : 'Waiting for the administrator to approve your account. Your data is safe on this phone and will upload automatically once approved.';
        setStatus({ phase: access.approvalStatus === 'rejected' ? 'rejected' : 'approval', message });
        return;
      }
      const before = await refreshPending();
      const legacy = await getMeta('legacy');
      const entriesQueued = before.filter((i) => i.kind === 'txn' && !i.deleted).length;
      const receiptsQueued = opts && opts.pullOnly ? 0 : await countPendingReceipts();
      const bigJob = !(opts && opts.pullOnly) && legacy && legacy.queuedAt && !legacy.finishedAt && (entriesQueued > 0 || receiptsQueued > 0);
      const counts = { entriesDone: 0, receiptsDone: 0, entriesTotal: entriesQueued, receiptsTotal: receiptsQueued };
      const publish = () => setStatus({ migration: { stage: 'working', ...counts } });
      const progress = bigJob ? { entry: () => { counts.entriesDone += 1; publish(); }, receipt: () => { counts.receiptsDone += 1; publish(); } } : null;
      if (progress) publish();

      if (!(opts && opts.pullOnly)) await pushOutbox(userId, progress);
      const changed = await pullAll(userId);
      if (changed && host.reloadState) await host.reloadState();
      if (host.reloadTransfers) await host.reloadTransfers();
      const { error: syncMarkerError } = await client().rpc('mark_sync_complete');
      if (syncMarkerError) throw syncMarkerError;

      const left = await refreshPending();
      if (progress) {
        const verify = await verifyCounts(userId);
        await putMeta({ ...(await getMeta('legacy')), finishedAt: new Date().toISOString() });
        setStatus({ migration: { stage: 'done', ...counts, verify } });
      }
      const photoProblems = await countUploadErrors();
      setStatus({
        phase: left.some((i) => i.error) || photoProblems ? 'error' : 'synced',
        lastSyncAt: new Date().toISOString(),
        message: photoProblems ? `${photoProblems} receipt${photoProblems === 1 ? '' : 's'} could not be uploaded and ${photoProblems === 1 ? 'is' : 'are'} still on this phone.` : (left.some((i) => i.error) ? `Some changes could not be sent: ${left.find((i) => i.error).error}` : '')
      });
    } catch (e) {
      await refreshPending().catch(() => {});
      if (isNetworkErr(e)) setStatus({ phase: 'offline', message: 'No connection — will retry automatically.' });
      else if (isPermissionErr(e)) setStatus({ phase: 'error', message: `The server refused to sync: ${errText(e)}` });
      else if (isAuthErr(e)) setStatus({ phase: 'signed-out', message: 'Please sign in again.' });
      else setStatus({ phase: 'error', message: errText(e) });
    } finally {
      syncing = false;
      if (status.migration && status.migration.stage === 'working') setStatus({ migration: null });
      if (syncAgain) { syncAgain = false; scheduleSync(800); }
    }
  }

  async function countPendingReceipts() {
    let n = 0;
    const items = await host.dbGetAll('outbox');
    for (const item of items) {
      if (item.kind !== 'txn' || item.deleted) continue;
      const rec = await host.dbGetByUid('transactions', item.uid);
      if (rec) n += (rec.attachments || []).filter((a) => !a.path && a.dataUrl && !a.archived).length;
    }
    return n;
  }

  async function countUploadErrors() {
    const txns = await host.dbGetAll('transactions');
    return txns.reduce((n, t) => n + (t.attachments || []).filter((a) => a.uploadError).length, 0);
  }

  async function verifyCounts(userId) {
    try {
      const { count, error } = await client().from('transactions').select('uid', { count: 'exact', head: true }).eq('user_id', userId).is('deleted_at', null);
      if (error) throw error;
      const local = (await host.dbGetAll('transactions')).length;
      return { cloudEntries: count, localEntries: local };
    } catch (_) { return null; }
  }

  // -------------------------------------------------------------------------
  // Photos on demand
  // -------------------------------------------------------------------------
  const blobCache = new Map();        // path -> Blob (small LRU)
  const urlCache = new Map();         // path -> object URL
  const exportCache = new Map();      // attachment key -> data URL ready for PDF/Excel (JPEG or PDF)
  // Old local-only attachments have no id, so fall back to something that is unique per file.
  const keyOf = (a) => a.id || a.path || `${a.name}|${a.size}|${a.dataUrl ? a.dataUrl.length : 0}`;
  const CACHE_LIMIT = 24;

  function touchCache(path, blob) {
    blobCache.delete(path); blobCache.set(path, blob);
    while (blobCache.size > CACHE_LIMIT) {
      const oldest = blobCache.keys().next().value;
      blobCache.delete(oldest);
      const u = urlCache.get(oldest); if (u) { URL.revokeObjectURL(u); urlCache.delete(oldest); }
    }
  }

  async function fetchBlob(att) {
    if (blobCache.has(att.path)) { const b = blobCache.get(att.path); touchCache(att.path, b); return b; }
    const { data, error } = await client().storage.from(BUCKET).download(att.path);
    if (error) throw error;
    touchCache(att.path, data);
    return data;
  }

  // Display URL for <img>. Local (not yet uploaded) photos use their data URL.
  async function imageUrl(att) {
    if (att.dataUrl) return att.dataUrl;
    if (!att.path || att.archived) return null;
    if (urlCache.has(att.path)) return urlCache.get(att.path);
    const blob = await fetchBlob(att);
    const url = URL.createObjectURL(blob);
    urlCache.set(att.path, url);
    return url;
  }

  async function toJpegDataUrl(blob) {
    const bmp = await decodeImage(blob);
    const c = document.createElement('canvas');
    c.width = bmp.naturalWidth || bmp.width; c.height = bmp.naturalHeight || bmp.height;
    const ctx = c.getContext('2d', { alpha: false });
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(bmp, 0, 0);
    if (bmp.close) bmp.close();
    return c.toDataURL('image/jpeg', 0.88);
  }

  // Makes every listed attachment available as a data URL that the PDF/Excel
  // builders can embed (they need real JPEG bytes, so WebP is converted).
  async function hydrate(atts, onProgress) {
    const todo = atts.filter((a) => a && !a.archived && !exportCache.has(keyOf(a)) && (a.dataUrl || a.path));
    let done = 0;
    const queue = todo.slice();
    async function worker() {
      while (queue.length) {
        const att = queue.shift();
        try {
          const blob = att.dataUrl ? dataUrlToBlob(att.dataUrl) : await fetchBlob(att);
          const type = blob.type || att.mime;
          if (att.mime === 'application/pdf' || type === 'application/pdf') exportCache.set(keyOf(att), await blobToDataUrl(blob));
          else if (type === 'image/jpeg') exportCache.set(keyOf(att), att.dataUrl || await blobToDataUrl(blob));
          else exportCache.set(keyOf(att), await toJpegDataUrl(blob));
        } catch (_) { /* leave missing; export code skips attachments without data */ }
        done += 1;
        if (onProgress) onProgress(done, todo.length);
      }
    }
    await Promise.all([worker(), worker(), worker()]);
    // keep memory bounded between exports
    if (exportCache.size > 400) Array.from(exportCache.keys()).slice(0, exportCache.size - 400).forEach((k) => exportCache.delete(k));
  }
  function exportDataUrl(att) { return exportCache.get(keyOf(att)) || att.dataUrl || ''; }

  // -------------------------------------------------------------------------
  // Public API
  // -------------------------------------------------------------------------
  function attach(h) { host = h; }

  async function start() {
    if (!enabled || started) return;
    started = true;
    window.addEventListener('online', () => scheduleSync(500));
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState !== 'visible') return;
      const age = status.lastSyncAt ? Date.now() - new Date(status.lastSyncAt).getTime() : Infinity;
      if (age > 60000) scheduleSync(800);
    });
    await refreshPending();
    scheduleSync(300);
  }

  async function afterRestore() { await queueEverything(); }

  async function legacyInfo() {
    const l = await getMeta('legacy');
    if (!(l && l.queuedAt && !l.finishedAt)) return null;
    return { entries: l.entries || 0, employees: l.employees || 0, receipts: await countPendingReceipts() };
  }
  function dismissMigration() { setStatus({ migration: null }); }

  async function pendingCount() { const items = await host.dbGetAll('outbox'); return items.length; }
  async function pendingDetails() {
    const items = (await host.dbGetAll('outbox')).sort((a, b) => a.ts - b.ts);
    const stores = { txn: 'transactions', claim: 'reimbursements', emp: 'employees' };
    const details = [];
    for (const item of items) {
      const record = stores[item.kind] ? await host.dbGetByUid(stores[item.kind], item.uid) : null;
      const summary = item.kind === 'txn' && record
        ? `${record.date || 'No date'} · ${record.type || 'entry'} · ${Number(record.amount || 0).toFixed(2)} AED${record.category ? ` · ${record.category}` : ''}`
        : item.kind === 'claim' && record
          ? `${record.expenseDate || 'No date'} · ${record.category || 'Claim'} · ${Number(record.amount || 0).toFixed(2)} AED`
          : item.kind === 'emp' && record ? record.name : '';
      details.push({
        key: item.key, kind: item.kind, uid: item.uid, summary, error: item.error || '',
        attempts: item.attempts || 0, queuedAt: item.ts || null
      });
    }
    return details;
  }
  async function retryPending(key) {
    const item = await host.dbGet('outbox', key);
    if (!item) return;
    item.error = '';
    item.attempts = 0;
    item.ts = Date.now() + Math.random();
    await host.dbPut('outbox', item);
    await refreshPending();
    scheduleSync(100);
  }

  window.Cloud = {
    enabled, cfg,
    attach, start, hasAccountLink, syncNow: (o) => syncNow(o),
    onStatus: (fn) => { listeners.push(fn); },
    getStatus: () => status,
    storedSession, client, signIn, signUp, resetPassword, processRecoveryRedirect, updatePassword, signOut, adoptPhone,
    newUid, hashUid, compressFile, ensureCompressed,
    queueTxn, queueTxnDelete, queueClaim, queueClaimDelete, queueEmp, queueEmpDelete, queueSettings, afterRestore, pendingCount, pendingDetails, retryPending, legacyInfo, dismissMigration,
    imageUrl, hydrate, exportDataUrl, companyTotals, incomingTransfers, decideCashTransfer,
    requestVendor,
    _test: { processTxn, pullAll, putOutbox, compressImageBlob, dataUrlToBlob, blobToDataUrl, txnRow, localTxnFromRow, supportsWebp, uploadAttachment, processClaim, requestVendor, pullVendorRequests, pullCompany }
  };
}());
