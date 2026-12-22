-- Run after audit_vendor_requests.sql (and team_registered.sql). Safe to re-run.
-- Fixes found in the code audit. It replaces database functions and policies and
-- adds one column to change_requests. The only existing rows it touches are
-- sent-back approval requests that the person has since resubmitted; they are
-- marked "superseded". No amounts, dates or balances are changed.
--
-- 1. Staff edits of an approved expense were filed as a second "new expense", which
--    could never be approved (duplicate key).
-- 2. A resubmitted sent-back request stayed "needs_changes" and blocked month close
--    forever; an abandoned one could not be closed at all.
-- 3. Paying a reimbursement created an expense without a vendor, which the vendor
--    rule then refused.
-- 4. Receipt archiving failed for closed months and for entries from before vendors.
-- 5. Company totals and month-close balances subtracted a transfer between two app
--    accounts even though the receiving account's money is still company cash.
-- 6. Staff could not withdraw an entry that was never approved; it came back on the
--    next sync and could still be approved.
-- 7. Editing a confirmed transfer was silently ignored by the server.
-- 9. Rejecting a request stored the status "reject" instead of "rejected", so staff never
--    saw the rejection and the entry kept counting toward their balance.
-- 8. Staff could delete the receipts of their own reimbursement claims, and swap the
--    file behind an approved receipt without approval.

-- ---------------------------------------------------------------------------
-- Approval requests
-- ---------------------------------------------------------------------------
alter table public.change_requests add column if not exists dismissed_at timestamptz;

-- One place that files a request: it first retires any earlier sent-back request for
-- the same entry, then records (or refreshes) the single pending one.
create or replace function public.queue_change_request(p_user uuid, p_uid uuid, p_old jsonb, p_new jsonb)
returns void language plpgsql security definer set search_path=public as $$
begin
  update public.change_requests set status = 'superseded'
  where user_id = p_user and uid = p_uid and status = 'needs_changes';
  insert into public.change_requests(user_id, uid, old_row, new_row)
  values (p_user, p_uid, p_old, p_new)
  on conflict (user_id, uid) where status = 'pending'
  do update set new_row = excluded.new_row, created_at = now();
end $$;
revoke all on function public.queue_change_request(uuid, uuid, jsonb, jsonb) from public, anon, authenticated;

-- Rejections made since audit_workflow.sql were stored as "reject", which neither the
-- app nor the admin "Rejected" filter recognises. Store the status they expect.
update public.change_requests set status = 'rejected' where status = 'reject';

-- Sent-back requests that were already resubmitted no longer block anything.
update public.change_requests r set status = 'superseded'
where r.status = 'needs_changes'
  and exists (select 1 from public.change_requests n
              where n.user_id = r.user_id and n.uid = r.uid and n.id > r.id);

create or replace function public.guard_txn()
returns trigger language plpgsql security definer set search_path=public as $$
declare
  v_receiver uuid;
  v_existing public.transactions;
begin
  if tg_op = 'INSERT' and new.type = 'transfer' then
    if exists(select 1 from public.cash_transfer_requests r
      where r.sender_user_id = new.user_id and r.sender_uid = new.uid and r.status = 'processing') then
      return new;
    end if;
    select l.linked_user_id into v_receiver
    from public.employee_account_links l where l.employee_uid = new.employee_uid;
    if found then
      if v_receiver = new.user_id then raise exception 'Choose a different account to receive this transfer'; end if;
      if not exists(select 1 from public.profiles p where p.user_id = v_receiver and p.approved) then
        raise exception 'The linked account is not approved to receive transfers';
      end if;
      select * into v_existing from public.transactions t where t.user_id = new.user_id and t.uid = new.uid;
      if found then
        -- Already confirmed by the recipient. Re-sending the same transfer is harmless;
        -- changing it must not look successful while the server keeps the old amount.
        if (new.amount, new.txn_date, new.notes, new.employee_uid)
           is not distinct from (v_existing.amount, v_existing.txn_date, v_existing.notes, v_existing.employee_uid) then
          return null;
        end if;
        raise exception 'This transfer was already confirmed and cannot be changed. Ask an administrator to correct it.';
      end if;
      insert into public.cash_transfer_requests as pending_request(sender_user_id, sender_uid, receiver_user_id, details)
      values (new.user_id, new.uid, v_receiver, to_jsonb(new))
      on conflict (sender_user_id, sender_uid) do update
        set details = excluded.details, created_at = now()
        where pending_request.status = 'pending';
      return null;
    end if;
  end if;
  if auth.uid() is null or public.is_admin() then return new; end if;
  if tg_op = 'INSERT' then
    -- A new expense waits for approval. Sending an expense that already exists (the
    -- phone upserts) falls through so the ON CONFLICT update below files an edit.
    if new.type = 'expense'
       and not exists(select 1 from public.transactions t where t.user_id = new.user_id and t.uid = new.uid) then
      perform public.queue_change_request(new.user_id, new.uid, null, to_jsonb(new));
      return null;
    end if;
    return new;
  end if;
  if (new.type, new.amount, new.txn_date, new.notes, new.category, new.subcategory,
      new.employee_uid, new.employee_name, new.source, new.source_employee_uid,
      new.source_employee_name, new.vendor_id, new.vendor, new.invoice_number, new.vat_amount, new.vendor_trn,
      new.recorded_by, new.deleted_at is null)
     is not distinct from
     (old.type, old.amount, old.txn_date, old.notes, old.category, old.subcategory,
      old.employee_uid, old.employee_name, old.source, old.source_employee_uid,
      old.source_employee_name, old.vendor_id, old.vendor, old.invoice_number, old.vat_amount, old.vendor_trn,
      old.recorded_by, old.deleted_at is null)
     -- Adding receipts is free. Removing one, or pointing it at a different file, is a change.
     and not exists (
       select 1 from jsonb_array_elements(old.attachments) o
       where not exists (
         select 1 from jsonb_array_elements(new.attachments) n
         where n->>'id' = o->>'id' and n->>'path' is not distinct from o->>'path'
       )
     ) then return new; end if;
  perform public.queue_change_request(old.user_id, old.uid, to_jsonb(old), to_jsonb(new));
  return old;
end $$;

create or replace function public.decide_change_request(
  p_request_id bigint,
  p_action text,
  p_reason text default null,
  p_new_row jsonb default null
)
returns void language plpgsql security definer set search_path=public as $$
declare
  c public.change_requests;
  n public.transactions;
  source_row jsonb;
begin
  if not public.is_admin() then raise exception 'admin only'; end if;
  if p_action not in ('approve', 'reject', 'send_back') then raise exception 'invalid request decision'; end if;
  if p_action in ('reject', 'send_back') and nullif(btrim(p_reason), '') is null then
    raise exception 'a comment is required for this decision';
  end if;
  select * into c from public.change_requests
  where id = p_request_id and status in ('pending', 'needs_changes')
  for update;
  if not found then raise exception 'request is no longer pending'; end if;
  -- A request that was sent back is waiting for the staff member; an admin can only close it.
  if c.status = 'needs_changes' and p_action <> 'reject' then
    raise exception 'request is no longer pending';
  end if;

  if p_action = 'send_back' then
    update public.change_requests set status = 'needs_changes', decided_at = now(),
      decided_by = auth.uid(), decision_reason = btrim(p_reason)
    where id = p_request_id;
    return;
  end if;

  if p_action = 'approve' then
    source_row := c.new_row;
    if p_new_row is not null then
      source_row := source_row || jsonb_build_object(
        'amount', p_new_row->'amount',
        'txn_date', p_new_row->'txn_date',
        'notes', p_new_row->'notes',
        'category', p_new_row->'category',
        'subcategory', p_new_row->'subcategory',
        'vendor_id', p_new_row->'vendor_id',
        'invoice_number', p_new_row->'invoice_number',
        'vat_amount', p_new_row->'vat_amount',
        'vendor_trn', p_new_row->'vendor_trn'
      );
    end if;
    n := jsonb_populate_record(null::public.transactions, source_row);
    n.user_id := c.user_id;
    n.uid := c.uid;
    n.created_at := coalesce(n.created_at, now());
    n.updated_at := now();
    -- Also covers a "new expense" request that was filed for an entry which already exists.
    if c.old_row is null
       and not exists(select 1 from public.transactions t where t.user_id = c.user_id and t.uid = c.uid) then
      insert into public.transactions select n.*;
    else
      update public.transactions set type=n.type, amount=n.amount, txn_date=n.txn_date, notes=n.notes,
        category=n.category, subcategory=n.subcategory, employee_uid=n.employee_uid, employee_name=n.employee_name,
        source=n.source, source_employee_uid=n.source_employee_uid, source_employee_name=n.source_employee_name,
        vendor_id=n.vendor_id, vendor=n.vendor, invoice_number=n.invoice_number,
        vat_amount=n.vat_amount, vendor_trn=n.vendor_trn, recorded_by=n.recorded_by,
        attachments=n.attachments, deleted_at=n.deleted_at
      where user_id = c.user_id and uid = c.uid;
    end if;
  end if;
  update public.change_requests set status = case when p_action = 'approve' then 'approved' else 'rejected' end,
    decided_at = now(), decided_by = auth.uid(),
    decision_reason = nullif(btrim(p_reason), ''),
    new_row = case when p_action = 'approve' then to_jsonb(n) else new_row end
  where id = p_request_id;
end $$;
revoke all on function public.decide_change_request(bigint,text,text,jsonb) from public, anon;
grant execute on function public.decide_change_request(bigint,text,text,jsonb) to authenticated;

-- Staff delete an entry that was never approved: close its request so it does not
-- come back on the next sync and cannot be approved afterwards.
create or replace function public.withdraw_change_request(p_uid uuid)
returns void language plpgsql security definer set search_path=public as $$
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  update public.change_requests
  set status = 'withdrawn', decided_at = now(), decision_reason = 'Withdrawn by the person who submitted it'
  where user_id = auth.uid() and uid = p_uid and old_row is null and status in ('pending', 'needs_changes')
    and not exists(select 1 from public.transactions t where t.user_id = auth.uid() and t.uid = p_uid);
  update public.change_requests set dismissed_at = now()
  where user_id = auth.uid() and uid = p_uid and old_row is null
    and status in ('withdrawn', 'rejected') and dismissed_at is null;
end $$;
revoke all on function public.withdraw_change_request(uuid) from public, anon;
grant execute on function public.withdraw_change_request(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Vendor rule: reimbursement payments, and receipt-only changes
-- ---------------------------------------------------------------------------
create or replace function public.validate_transaction_vendor()
returns trigger language plpgsql security definer set search_path=public as $$
declare registered public.vendors;
begin
  if new.type <> 'expense' or new.deleted_at is not null then return new; end if;
  -- Marking receipts as archived must work on entries from before vendors existed.
  if tg_op = 'UPDATE'
     and (to_jsonb(old) - 'attachments' - 'updated_at') = (to_jsonb(new) - 'attachments' - 'updated_at') then
    return new;
  end if;
  -- The expense an administrator records when paying an approved reimbursement claim.
  if new.source = 'reimbursement' and public.is_admin() and new.user_id = auth.uid()
     and exists(select 1 from public.reimbursement_claims c
                where c.payment_txn_uid = new.uid and c.status in ('approved', 'paid')) then
    return new;
  end if;
  if new.vendor_id is null or nullif(btrim(new.invoice_number), '') is null then
    raise exception 'Choose a managed vendor and enter its invoice number';
  end if;
  select * into registered from public.vendors where id = new.vendor_id;
  if not found or (not registered.active and (tg_op <> 'UPDATE' or old.vendor_id is distinct from new.vendor_id)) then
    raise exception 'Choose an active vendor from the company directory';
  end if;
  if upper(regexp_replace(btrim(coalesce(new.vendor_trn, '')), '\s+', '', 'g'))
    <> upper(regexp_replace(btrim(registered.vendor_trn), '\s+', '', 'g')) then
    raise exception 'The vendor TRN must match the managed vendor record';
  end if;
  new.vendor := registered.name;
  new.vendor_trn := registered.vendor_trn;
  return new;
end $$;

-- Month lock: an administrator may still mark receipts as archived in a closed month.
create or replace function public.prevent_closed_period_changes()
returns trigger language plpgsql security definer set search_path=public as $$
declare locked_through date;
begin
  select (closed_month + interval '1 month' - interval '1 day')::date into locked_through
  from public.month_closures order by closed_month desc limit 1;
  if locked_through is null then
    if tg_op = 'DELETE' then return old; else return new; end if;
  end if;
  if tg_op = 'UPDATE' and (auth.uid() is null or public.is_admin())
     and (to_jsonb(old) - 'attachments' - 'updated_at') = (to_jsonb(new) - 'attachments' - 'updated_at') then
    return new;
  end if;
  if (tg_op = 'INSERT' and new.txn_date <= locked_through)
    or (tg_op = 'UPDATE' and (old.txn_date <= locked_through or new.txn_date <= locked_through))
    or (tg_op = 'DELETE' and old.txn_date <= locked_through) then
    raise exception 'Transactions dated on or before % are locked after month close', locked_through;
  end if;
  if tg_op = 'DELETE' then return old; else return new; end if;
end $$;

-- ---------------------------------------------------------------------------
-- Company totals: a transfer the recipient confirmed stays inside the company
-- (the receiving account holds that cash), so it is not an outflow. Transfers to
-- someone without an app account, and unconfirmed ones, are unchanged.
-- ---------------------------------------------------------------------------
create or replace function public.admin_ledger_totals()
returns jsonb language plpgsql security definer set search_path=public as $$
declare result jsonb;
begin
  if not public.is_admin() then raise exception 'admin only'; end if;
  select jsonb_build_object(
    'received', coalesce(sum(t.amount) filter (where t.type = 'received' and t.source is distinct from 'transfer'), 0),
    'expenses', coalesce(sum(t.amount) filter (where t.type = 'expense'), 0),
    'transferred', coalesce(sum(t.amount) filter (where t.type = 'transfer' and not exists(
       select 1 from public.cash_transfer_requests r
       where r.status = 'confirmed' and r.sender_user_id = t.user_id and r.sender_uid = t.uid)), 0)
  ) into result
  from public.transactions t where t.deleted_at is null;
  return result;
end $$;
revoke all on function public.admin_ledger_totals() from public, anon;
grant execute on function public.admin_ledger_totals() to authenticated;

create or replace function public.close_month(p_month date)
returns table(closed_month date, closing_balance numeric, closed_at timestamptz)
language plpgsql security definer set search_path=public as $$
declare v_latest date;
begin
  if not public.is_admin() then raise exception 'admin only'; end if;
  if p_month is null or p_month <> date_trunc('month', p_month)::date then
    raise exception 'Choose the first day of a month';
  end if;
  if p_month >= date_trunc('month', current_date)::date then
    raise exception 'Only a completed month can be closed';
  end if;
  lock table public.transactions in share row exclusive mode;
  lock table public.reimbursement_claims in share row exclusive mode;
  select max(c.closed_month) into v_latest from public.month_closures c;
  if v_latest is not null and p_month <= v_latest then
    raise exception 'Choose a month later than the most recently closed month (%)', v_latest;
  end if;
  if exists (
    select 1 from public.change_requests r
    where r.status in ('pending', 'needs_changes')
      and (r.new_row->>'txn_date')::date < (p_month + interval '1 month')::date
  ) then
    raise exception 'Resolve pending or returned transaction approvals before closing this month';
  end if;
  if exists (
    select 1 from public.cash_transfer_requests r
    where r.status = 'pending'
      and (r.details->>'txn_date')::date < (p_month + interval '1 month')::date
  ) then
    raise exception 'Resolve pending transfer confirmations before closing this month';
  end if;
  if exists (
    select 1 from public.reimbursement_claims r
    where r.status in ('submitted', 'approved')
      and r.expense_date < (p_month + interval '1 month')::date
  ) then
    raise exception 'Resolve reimbursement claims before closing this month';
  end if;
  select coalesce(sum(case t.type when 'received' then t.amount when 'expense' then -t.amount
    when 'transfer' then case when exists(
        select 1 from public.cash_transfer_requests r
        where r.status = 'confirmed' and r.sender_user_id = t.user_id and r.sender_uid = t.uid)
      then 0 else -t.amount end
    else 0 end), 0)
  into closing_balance
  from public.transactions t
  where t.deleted_at is null and t.txn_date < (p_month + interval '1 month')::date
    and not (t.type = 'received' and t.source = 'transfer');
  insert into public.month_closures(closed_month, closing_balance, closed_by)
  values(p_month, closing_balance, auth.uid())
  returning month_closures.closed_month, month_closures.closing_balance, month_closures.closed_at
  into closed_month, closing_balance, closed_at;
  return next;
end $$;
revoke all on function public.close_month(date) from public, anon;
grant execute on function public.close_month(date) to authenticated;

-- ---------------------------------------------------------------------------
-- Receipt files: staff cannot remove a file that an entry OR a reimbursement claim uses.
-- ---------------------------------------------------------------------------
drop policy if exists receipts_delete on storage.objects;
create policy receipts_delete on storage.objects for delete to authenticated
  using (bucket_id = 'receipts' and (public.is_admin() or (
    (storage.foldername(name))[1] = auth.uid()::text
    and not exists (select 1 from public.transactions t, jsonb_array_elements(t.attachments) a
                    where t.user_id = auth.uid() and a->>'path' = storage.objects.name)
    and not exists (select 1 from public.reimbursement_claims c, jsonb_array_elements(c.attachments) a
                    where c.claimant_user_id = auth.uid() and a->>'path' = storage.objects.name))));
