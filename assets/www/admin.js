/* WOFL Petty Cash — admin dashboard: usage meters, approvals, receipt archive, backups.
   Everything here is enforced by the database: a non-admin login sees nothing. */
(function () {
  'use strict';

  const cfg = window.WOFL_CLOUD || {};
  const GB = 1024 * 1024 * 1024;
  const STORAGE_LIMIT = 1 * GB;     // Supabase Free: 1 GB file storage
  const DB_LIMIT = 500 * 1024 * 1024; // Supabase Free: 500 MB database
  const BUCKET = 'receipts';
  const $ = (id) => document.getElementById(id);

  if (!cfg.url || !cfg.anonKey) {
    $('admLogin').classList.remove('hidden');
    $('admLoginMsg').textContent = 'Cloud sync is not configured. Add the project URL and key in config.js before signing in.';
    $('admLoginMsg').classList.remove('hidden');
    return;
  }

  const sb = window.supabase.createClient(cfg.url, cfg.anonKey, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storageKey: 'wofl-petty-cash-auth' }
  });
  window.woflClient = sb;

  const fmtMB = (b) => `${(b / 1048576).toFixed(b < 10485760 ? 1 : 0)} MB`;
  const safe = (s) => String(s || 'unknown').replace(/[\\/:*?"<>|\r\n]+/g, '-').trim().slice(0, 60) || 'unknown';
  const monthKey = (d) => String(d).slice(0, 7);

  // ------------------------------------------------------------------ auth
  async function boot() {
    const { data } = await sb.auth.getSession();
    if (!data.session) return showLogin();
    await enter();
  }

  function showLogin(msg) {
    document.body.classList.add('is-guest');
    $('admPageTitle').textContent = 'Administrator sign-in';
    $('admMain').classList.add('hidden');
    document.querySelectorAll('.adm-nav').forEach((nav) => nav.classList.add('hidden'));
    $('admSignOut').classList.add('hidden');
    $('admLogin').classList.remove('hidden');
    $('admLoginMsg').textContent = msg || '';
    $('admLoginMsg').classList.toggle('hidden', !msg);
  }

  async function enter() {
    const { data: userData } = await sb.auth.getUser();
    const uid = userData && userData.user && userData.user.id;
    const { data: me, error } = await sb.from('profiles').select('is_admin,approved,approval_status').eq('user_id', uid).maybeSingle();
    if (error || !me || !me.is_admin || !me.approved) {
      return showLogin('This account is not an administrator. Sign in with the admin account.');
    }
    $('admLogin').classList.add('hidden');
    $('admMain').classList.remove('hidden');
    document.body.classList.remove('is-guest');
    $('admPageTitle').textContent = 'Home';
    document.querySelectorAll('.adm-nav').forEach((nav) => nav.classList.remove('hidden'));
    $('admSignOut').classList.remove('hidden');
    await refreshAll();
  }

  $('admLoginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = $('admEmail').value.trim();
    const email = cfg.loginDomain && !id.includes('@') ? `${id.toLowerCase()}@${cfg.loginDomain}` : id;
    const { error } = await sb.auth.signInWithPassword({ email, password: $('admPassword').value });
    if (error) return showLogin(/invalid/i.test(error.message) ? 'Wrong email or password.' : error.message);
    await enter();
  });
  $('admSignOut').addEventListener('click', async () => { await sb.auth.signOut(); showLogin(); });

  // ------------------------------------------------------------------ meters
  async function refreshAll() {
    await Promise.all([loadStats(), loadMonths(), loadApprovals()]);
  }

  function setMeter(prefix, used, limit, note) {
    const pct = Math.min(100, (used / limit) * 100);
    $(`${prefix}Text`).textContent = `${fmtMB(used)} of ${fmtMB(limit)} (${pct.toFixed(0)}%)`;
    const fill = $(`${prefix}Fill`);
    fill.style.width = `${Math.max(pct, used ? 1 : 0)}%`;
    fill.className = `meter-fill${pct >= 90 ? ' bad' : pct >= 70 ? ' warn' : ''}`;
    $(`${prefix}Note`).textContent = note || '';
  }

  let monthlyBytes = [];
  async function loadStats() {
    const { data, error } = await sb.rpc('admin_stats');
    if (error) { $('mCounts').textContent = `Could not load usage: ${error.message}`; return; }
    if (!data) { $('mCounts').textContent = 'Usage information is not available right now.'; return; }
    const avg = monthlyBytes.length ? monthlyBytes.reduce((a, b) => a + b, 0) / monthlyBytes.length : 0;
    const left = STORAGE_LIMIT - data.storage_bytes;
    let note = `${data.storage_files} receipt files stored.`;
    if (avg > 0) note += ` Recent months add about ${fmtMB(avg)} a month, so the free 1 GB lasts roughly ${Math.max(0, Math.floor(left / avg))} more month(s) before you need to archive.`;
    if (data.storage_bytes / STORAGE_LIMIT >= 0.8) note += ' Archive older months below now.';
    setMeter('mStorage', data.storage_bytes, STORAGE_LIMIT, note);
    setMeter('mDb', data.db_bytes, DB_LIMIT, 'Includes Supabase\u2019s own system tables. Entries are tiny; this grows very slowly.');
    $('mCounts').textContent = `${data.entries} entries \u00b7 ${data.users} approved users`;
  }

  async function loadApprovals() {
    const { data, error } = await sb.from('profiles').select('user_id,email,created_at,approval_status').eq('approval_status', 'pending').order('created_at');
    const rows = $('admApprovalRows');
    const pendingAlert = $('admPendingAlert');
    $('admApprovalStatus').textContent = '';
    rows.innerHTML = '';
    if (error) {
      $('admApprovals').classList.remove('hidden');
      if (pendingAlert) pendingAlert.classList.add('hidden');
      $('admApprovalStatus').textContent = `Could not load account approvals: ${error.message}`;
      return;
    }
    if (pendingAlert) {
      const count = (data || []).length;
      pendingAlert.classList.toggle('hidden', count === 0);
      $('admPendingCount').textContent = `${count} account${count === 1 ? '' : 's'} need approval`;
    }
    $('admApprovals').classList.toggle('hidden', !(data && data.length));
    (data || []).forEach((p) => {
      const tr = document.createElement('tr');
      const td = document.createElement('td'); td.textContent = p.email || p.user_id; td.dataset.label = 'Account';
      const tdBtn = document.createElement('td'); tdBtn.className = 'num'; tdBtn.dataset.label = 'Decision';
      const reason = document.createElement('input');
      reason.type = 'text'; reason.maxLength = 500; reason.placeholder = 'Reason required to reject';
      reason.setAttribute('aria-label', `Reason to reject ${p.email || p.user_id}`);
      const approve = document.createElement('button'); approve.className = 'btn btn-small btn-primary'; approve.textContent = 'Approve';
      const reject = document.createElement('button'); reject.className = 'btn btn-small btn-secondary'; reject.textContent = 'Reject';
      const decide = async (approvalStatus) => {
        if (approvalStatus === 'rejected' && !reason.value.trim()) {
          $('admApprovalStatus').textContent = 'Enter a reason before rejecting this account.';
          reason.focus();
          return;
        }
        approve.disabled = reject.disabled = true;
        try {
          const { error: updateError } = await sb.rpc('decide_user_access', {
            p_user_id: p.user_id, p_status: approvalStatus, p_reason: reason.value.trim() || null
          });
          if (updateError) throw updateError;
          await Promise.all([loadApprovals(), loadStats()]);
        } catch (updateError) {
          approve.disabled = reject.disabled = false;
          $('admApprovalStatus').textContent = `Could not ${approvalStatus === 'approved' ? 'approve' : 'reject'} this account: ${updateError.message || updateError}`;
        }
      };
      approve.onclick = () => decide('approved');
      reject.onclick = () => decide('rejected');
      tdBtn.append(reason, approve, reject); tr.append(td, tdBtn); rows.appendChild(tr);
    });
  }

  // ------------------------------------------------------------------ archive
  let monthRows = [];
  async function loadMonths() {
    const { data, error } = await sb.from('receipt_usage').select('month,files,bytes');
    const body = $('admMonthRows');
    body.innerHTML = '';
    if (error) {
      const row = document.createElement('tr');
      const cell = document.createElement('td');
      cell.colSpan = 4;
      cell.textContent = `Could not load receipt months: ${error.message}`;
      row.appendChild(cell);
      body.appendChild(row);
      return;
    }
    const byMonth = new Map();
    (data || []).forEach((r) => {
      const k = monthKey(r.month);
      const cur = byMonth.get(k) || { month: k, files: 0, bytes: 0 };
      cur.files += Number(r.files); cur.bytes += Number(r.bytes);
      byMonth.set(k, cur);
    });
    monthRows = Array.from(byMonth.values()).sort((a, b) => b.month.localeCompare(a.month));
    monthlyBytes = monthRows.slice(0, 3).map((m) => m.bytes);
    if (!monthRows.length) { body.innerHTML = '<tr><td colspan="4">No receipts in the cloud.</td></tr>'; return; }
    monthRows.forEach((m) => {
      const tr = document.createElement('tr');
      const c1 = document.createElement('td'); c1.textContent = m.month; c1.dataset.label = 'Month';
      const c2 = document.createElement('td'); c2.className = 'num'; c2.textContent = m.files; c2.dataset.label = 'Receipts';
      const c3 = document.createElement('td'); c3.className = 'num'; c3.textContent = fmtMB(m.bytes); c3.dataset.label = 'Size';
      const c4 = document.createElement('td'); c4.className = 'num'; c4.dataset.label = 'Action';
      const b = document.createElement('button'); b.className = 'btn btn-small btn-secondary'; b.textContent = 'Archive\u2026';
      b.onclick = () => archiveMonth(m.month, b);
      c4.appendChild(b); tr.append(c1, c2, c3, c4); body.appendChild(tr);
    });
    loadStats();
  }

  async function fetchAll(table, select, filter, ownerColumn = 'user_id') {
    const out = [];
    for (let from = 0; ; from += 1000) {
      let q = sb.from(table).select(select).order(ownerColumn, { ascending: true }).order('uid', { ascending: true }).range(from, from + 999);
      if (filter) q = filter(q);
      const { data, error } = await q;
      if (error) throw error;
      out.push(...data);
      if (data.length < 1000) break;
    }
    return out;
  }

  const extFor = (mime) => (mime === 'image/webp' ? 'webp' : mime === 'application/pdf' ? 'pdf' : 'jpg');
  const log = (id, text) => { $(id).textContent = text; };

  let pendingArchive = null;

  async function archiveMonth(month, button) {
    if (pendingArchive) {
      log('admArchiveLog', 'Finish the previously downloaded archive before starting another month.');
      return;
    }
    $('admStep2').classList.add('hidden');
    document.querySelectorAll('#admMonthRows button').forEach((b) => { b.disabled = true; });
    try {
      const [y, m] = month.split('-').map(Number);
      const start = `${month}-01`;
      const end = new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10);
      log('admArchiveLog', `Collecting ${month}\u2026`);
      const [txns, claims] = await Promise.all([
        fetchAll('transactions', 'user_id,uid,txn_date,type,amount,notes,recorded_by,attachments,updated_at', (q) => q.gte('txn_date', start).lt('txn_date', end).is('deleted_at', null)),
        fetchAll('reimbursement_claims', 'id,uid,claimant_user_id,expense_date,amount,description,category,attachments',
          (q) => q.gte('expense_date', start).lt('expense_date', end), 'claimant_user_id')
      ]);
      const settings = await sb.from('user_settings').select('user_id,profile');
      const profiles = await sb.from('profiles').select('user_id,email');
      const nameOf = new Map();
      (profiles.data || []).forEach((p) => nameOf.set(p.user_id, p.email));
      (settings.data || []).forEach((s) => { if (s.profile && s.profile.fullName) nameOf.set(s.user_id, `${s.profile.fullName}`); });

      const items = [];
      txns.forEach((t) => (t.attachments || []).forEach((a) => {
        if (a.path && !a.archived) items.push({
          table: 'transactions', row: t, ownerId: t.user_id, uid: t.uid, date: t.txn_date,
          type: t.type, amount: t.amount, notes: t.notes, recordedBy: t.recorded_by, a,
          who: safe(nameOf.get(t.user_id))
        });
      }));
      claims.forEach((claim) => (claim.attachments || []).forEach((a) => {
        if (a.path && !a.archived) items.push({
          table: 'reimbursement_claims', row: claim, ownerId: claim.claimant_user_id, uid: claim.uid,
          date: claim.expense_date, type: 'reimbursement', amount: claim.amount,
          notes: `${claim.category} · ${claim.description}`, recordedBy: 'Reimbursement claim', a,
          who: safe(nameOf.get(claim.claimant_user_id))
        });
      }));
      if (!items.length) { log('admArchiveLog', 'Nothing to archive for that month.'); return; }

      const entries = [];
      const index = [['File', 'Date', 'Type', 'Amount', 'Notes', 'Recorded by', 'Staff account']];
      let done = 0; let failed = 0; let totalBytes = 0;
      const queue = items.slice();
      async function worker() {
        while (queue.length) {
          const it = queue.shift();
          const { data, error } = await sb.storage.from(BUCKET).download(it.a.path);
          if (error || !data) { failed += 1; } else {
            const buf = new Uint8Array(await data.arrayBuffer());
            const name = `${month}/${it.who}/${it.date}_${it.type}_${Number(it.amount).toFixed(2)}_${String(it.a.id).slice(0, 8)}.${extFor(it.a.mime)}`;
            entries.push({ name, data: buf });
            totalBytes += buf.length;
            index.push([name, it.date, it.type, Number(it.amount), it.notes || '', it.recordedBy || '', it.who || '']);
          }
          done += 1;
          log('admArchiveLog', `Downloading receipts\u2026 ${done} of ${items.length}`);
        }
      }
      await Promise.all([worker(), worker(), worker(), worker()]);
      if (failed) { log('admArchiveLog', `${failed} receipt(s) could not be downloaded, so nothing was changed. Check your connection and try again.`); return; }

      const book = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(index), 'Receipts');
      entries.push({ name: `${month}/index.xlsx`, data: new Uint8Array(XLSX.write(book, { bookType: 'xlsx', type: 'array' })) });
      const blob = buildZip(entries);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a'); a.href = url; a.download = `WOFL-receipts-${month}.zip`;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60000);

      pendingArchive = { month, items, totalBytes };
      log('admArchiveLog', `Downloaded WOFL-receipts-${month}.zip (${items.length} receipts, ${fmtMB(totalBytes)}). Open it once to check it, and copy it somewhere safe.`);
      $('admStep2Text').textContent = `I opened WOFL-receipts-${month}.zip and saved a copy somewhere safe (computer plus Drive or USB). I understand the ${items.length} receipt photos will be removed from the cloud and cannot be recovered from here.`;
      $('admSavedConfirm').checked = false;
      $('admDeleteBtn').disabled = true;
      $('admStep2').classList.remove('hidden');
    } catch (err) {
      log('admArchiveLog', `Could not archive: ${err.message || err}`);
    } finally {
      document.querySelectorAll('#admMonthRows button').forEach((b) => { b.disabled = false; });
    }
  }

  $('admSavedConfirm').addEventListener('change', (e) => { $('admDeleteBtn').disabled = !e.target.checked; });

  $('admDeleteBtn').addEventListener('click', async () => {
    if (!pendingArchive) return;
    const { month, items } = pendingArchive;
    $('admDeleteBtn').disabled = true;
    try {
      // 1) Mark database references archived before deleting any cloud object.
      // Transaction rows are re-read and updated with an updated_at guard so a receipt
      // added while the ZIP was being prepared is preserved rather than overwritten.
      const byRecord = new Map();
      items.forEach((i) => {
        const key = `${i.table}|${i.uid}`;
        if (!byRecord.has(key)) byRecord.set(key, { ...i, attachmentIds: [] });
        byRecord.get(key).attachmentIds.push(i.a.id);
      });
      for (const archived of byRecord.values()) {
        if (archived.table === 'reimbursement_claims') {
          const { error } = await sb.rpc('archive_reimbursement_receipts', {
            p_claim_id: archived.row.id, p_attachment_ids: archived.attachmentIds
          });
          if (error) throw error;
          continue;
        }

        const ids = new Set(archived.attachmentIds);
        let saved = false;
        for (let attempt = 0; attempt < 3 && !saved; attempt += 1) {
          const { data: current, error: readError } = await sb.from('transactions')
            .select('attachments,updated_at')
            .eq('user_id', archived.row.user_id).eq('uid', archived.row.uid).maybeSingle();
          if (readError) throw readError;
          if (!current) throw new Error('An entry changed or disappeared during archiving. No receipt files were deleted; prepare the archive again.');

          const currentAttachments = current.attachments || [];
          if (archived.attachmentIds.some((id) => !currentAttachments.some((a) => a.id === id))) {
            throw new Error('A receipt is no longer attached to its entry. No receipt files were deleted; prepare the archive again.');
          }
          if (archived.attachmentIds.every((id) => currentAttachments.some((a) => a.id === id && a.archived))) {
            saved = true;
            break;
          }

          const attachments = currentAttachments.map((a) => (ids.has(a.id) ? { ...a, archived: true } : a));
          const { data: updated, error: updateError } = await sb.from('transactions')
            .update({ attachments })
            .eq('user_id', archived.row.user_id).eq('uid', archived.row.uid)
            .eq('updated_at', current.updated_at).select('uid');
          if (updateError) throw updateError;
          saved = !!(updated && updated.length);
        }
        if (!saved) throw new Error('An entry kept changing during archiving. No receipt files were deleted; retry the archive.');
      }

      // 2) All references are now archived. Only now remove the backed-up cloud files.
      const paths = items.map((i) => i.a.path);
      for (let i = 0; i < paths.length; i += 100) {
        const { error } = await sb.storage.from(BUCKET).remove(paths.slice(i, i + 100));
        if (error) throw error;
        log('admArchiveLog', `Removing files\u2026 ${Math.min(i + 100, paths.length)} of ${paths.length}`);
      }
      log('admArchiveLog', `Done. ${items.length} receipts from ${month} were removed from the cloud (${fmtMB(pendingArchive.totalBytes)} freed).`);
      $('admStep2').classList.add('hidden');
      pendingArchive = null;
      await refreshAll();
    } catch (err) {
      log('admArchiveLog', `Stopped: ${err.message || err}. Your ZIP is complete; database markers or cloud cleanup may be partial. Retry to finish archiving.`);
    } finally {
      if (pendingArchive) $('admDeleteBtn').disabled = !$('admSavedConfirm').checked;
    }
  });

  // ------------------------------------------------------------------ backups
  function download(name, type, content) {
    const blob = content instanceof Blob ? content : new Blob([content], { type });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = url; a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }

  async function loadEverything() {
    const [txns, emps, profiles, settings, claims] = await Promise.all([
      fetchAll('transactions', '*'),
      fetchAll('employees', '*'),
      sb.from('profiles').select('*').then((r) => r.data || []),
      sb.from('user_settings').select('*').then((r) => r.data || []),
      fetchAll('reimbursement_claims', '*', null, 'claimant_user_id')
    ]);
    return { txns, emps, profiles, settings, claims };
  }

  // All entries: Excel has every column; PDF and JPEG show the main ones.
  woflExportButtons($('admEntriesExport'), async () => {
    log('admBackupLog', 'Collecting entries\u2026');
    const { txns, profiles, settings } = await loadEverything();
    const nameOf = new Map();
    profiles.forEach((p) => nameOf.set(p.user_id, p.email));
    settings.forEach((s) => { if (s.profile && s.profile.fullName) nameOf.set(s.user_id, s.profile.fullName); });
    const head = ['Staff', 'Branch', 'Date', 'Type', 'Category', 'Subcategory', 'Employee / source', 'Amount (AED)', 'Notes', 'Vendor', 'Invoice number', 'VAT amount (AED)', 'Vendor TRN', 'Recorded by', 'Receipts', 'Archived receipts', 'Created', 'Deleted'];
    const branch = new Map(); settings.forEach((s) => branch.set(s.user_id, s.profile && s.profile.branch));
    const rows = txns.map((t) => [
        nameOf.get(t.user_id), branch.get(t.user_id), t.txn_date, t.type, t.category, t.subcategory,
        t.type === 'transfer' ? t.employee_name : (t.type === 'received' ? (t.source === 'employee' ? `Employee: ${t.source_employee_name}` : 'Bank') : ''),
        Number(t.type === 'received' ? t.amount : -t.amount), t.notes, t.vendor, t.invoice_number, t.vat_amount, t.vendor_trn, t.recorded_by,
        (t.attachments || []).length, (t.attachments || []).filter((a) => a.archived).length, t.created_at, t.deleted_at || ''
    ]);
    log('admBackupLog', `${txns.length} entries (deleted ones are marked in the last column).`);
    return {
      title: 'All entries', name: `WOFL-all-entries-${new Date().toISOString().slice(0, 10)}`, head, rows,
      print: {
        head: ['Date', 'Staff', 'Type', 'Category', 'Vendor', 'Amount (AED)', 'Notes', 'Deleted'],
        rows: txns.map((t) => [t.txn_date, nameOf.get(t.user_id) || '', t.type, t.category || '', t.vendor || '', Number(t.type === 'received' ? t.amount : -t.amount), t.notes || '', t.deleted_at ? 'Yes' : ''])
      }
    };
  });

  $('admJsonBtn').addEventListener('click', async () => {
    log('admBackupLog', 'Collecting all data\u2026');
    try {
      const all = await loadEverything();
      download(`WOFL-full-data-${new Date().toISOString().slice(0, 10)}.json`, 'application/json', JSON.stringify({ exportedAt: new Date().toISOString(), profiles: all.profiles, user_settings: all.settings, employees: all.emps, transactions: all.txns, reimbursement_claims: all.claims }));
      log('admBackupLog', `Downloaded ${all.txns.length} entries, ${all.claims.length} reimbursement claims, ${all.emps.length} employees, ${all.profiles.length} accounts. Receipt photos are not included \u2014 they are in the monthly ZIPs.`);
    } catch (err) { log('admBackupLog', `Failed: ${err.message || err}`); }
  });

  // ------------------------------------------------------------------ minimal ZIP writer (store-only; photos are already compressed)
  const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n += 1) { let c = n; for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  function crc32(bytes) { let c = 0xFFFFFFFF; for (let i = 0; i < bytes.length; i += 1) c = CRC[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }

  function buildZip(files) {
    const enc = new TextEncoder();
    const parts = []; const central = []; let offset = 0;
    const d = new Date();
    const dosTime = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
    const dosDate = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
    files.forEach((f) => {
      const name = enc.encode(f.name); const crc = crc32(f.data);
      const lh = new DataView(new ArrayBuffer(30));
      lh.setUint32(0, 0x04034B50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true); lh.setUint16(8, 0, true);
      lh.setUint16(10, dosTime, true); lh.setUint16(12, dosDate, true); lh.setUint32(14, crc, true);
      lh.setUint32(18, f.data.length, true); lh.setUint32(22, f.data.length, true); lh.setUint16(26, name.length, true); lh.setUint16(28, 0, true);
      parts.push(new Uint8Array(lh.buffer), name, f.data);
      const ch = new DataView(new ArrayBuffer(46));
      ch.setUint32(0, 0x02014B50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x0800, true); ch.setUint16(10, 0, true);
      ch.setUint16(12, dosTime, true); ch.setUint16(14, dosDate, true); ch.setUint32(16, crc, true);
      ch.setUint32(20, f.data.length, true); ch.setUint32(24, f.data.length, true); ch.setUint16(28, name.length, true);
      ch.setUint32(42, offset, true);
      central.push(new Uint8Array(ch.buffer), name);
      offset += 30 + name.length + f.data.length;
    });
    const centralSize = central.reduce((n, p) => n + p.length, 0);
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054B50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
    end.setUint32(12, centralSize, true); end.setUint32(16, offset, true);
    return new Blob([...parts, ...central, new Uint8Array(end.buffer)], { type: 'application/zip' });
  }

  window.WoflAdmin = { _test: { buildZip, crc32 } };
  boot().catch((e) => showLogin(`Could not open administrator tools: ${e.message || e}`));
}());
