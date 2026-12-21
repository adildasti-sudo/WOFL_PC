-- Run after audit_followup.sql.
-- Adds managed vendors, explicit account rejection, and change-request send-back/edit approval.

create table if not exists public.vendors (
  id uuid primary key default gen_random_uuid(),
  name text not null check (btrim(name) <> ''),
  vendor_trn text not null check (btrim(vendor_trn) <> ''),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists vendors_name_normalized_unique
  on public.vendors (lower(regexp_replace(btrim(name), '\s+', ' ', 'g')));
create unique index if not exists vendors_trn_normalized_unique
  on public.vendors (upper(regexp_replace(btrim(vendor_trn), '\s+', '', 'g')));

alter table public.vendors enable row level security;
revoke all on public.vendors from public, anon;
grant select, insert, update on public.vendors to authenticated;
drop policy if exists vendors_read on public.vendors;
create policy vendors_read on public.vendors for select to authenticated
  using ((active and public.is_approved()) or public.is_admin());
drop policy if exists vendors_admin_manage on public.vendors;
create policy vendors_admin_manage on public.vendors for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

drop trigger if exists vendors_touch_updated_at on public.vendors;
create trigger vendors_touch_updated_at before update on public.vendors
  for each row execute function public.touch_updated_at();

alter table public.transactions add column if not exists vendor_id uuid
  references public.vendors(id) on delete restrict;
create index if not exists transactions_vendor_id_idx on public.transactions(vendor_id);

create or replace function public.validate_transaction_vendor()
returns trigger language plpgsql security definer set search_path=public as $$
declare registered public.vendors;
begin
  if new.type <> 'expense' or new.deleted_at is not null then return new; end if;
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
revoke all on function public.validate_transaction_vendor() from public, anon, authenticated;
drop trigger if exists b_validate_transaction_vendor on public.transactions;
create trigger b_validate_transaction_vendor before insert or update on public.transactions
  for each row execute function public.validate_transaction_vendor();

alter table public.profiles add column if not exists approval_status text not null default 'pending';
alter table public.profiles add column if not exists approval_reason text;
update public.profiles
set approval_status = case
  when approved then 'approved'
  when approval_status = 'approved' then 'pending'
  else approval_status
end;
do $$
begin
  if not exists (select 1 from pg_constraint where conrelid='public.profiles'::regclass and conname='profiles_approval_status_check') then
    alter table public.profiles add constraint profiles_approval_status_check
      check (approval_status in ('pending', 'approved', 'rejected'));
  end if;
end $$;

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path=public as $$
declare code text; allow_user boolean;
begin
  select value into code from public.app_config where key = 'invite_code';
  allow_user := coalesce(code is not null and code <> ''
    and lower(trim(new.raw_user_meta_data ->> 'invite_code')) = lower(trim(code)), false);
  insert into public.profiles (user_id, email, approved, approval_status)
  values (new.id, new.email, allow_user, case when allow_user then 'approved' else 'pending' end)
  on conflict (user_id) do nothing;
  return new;
end $$;

create or replace function public.decide_user_access(p_user_id uuid, p_status text, p_reason text default null)
returns void language plpgsql security definer set search_path=public as $$
begin
  if not public.is_admin() then raise exception 'admin only'; end if;
  if p_status is null or p_status not in ('approved', 'rejected') then raise exception 'invalid account decision'; end if;
  if p_user_id = auth.uid() and p_status = 'rejected' then raise exception 'you cannot reject your own admin account'; end if;
  if p_status = 'rejected' and nullif(btrim(p_reason), '') is null then
    raise exception 'a reason is required when rejecting an account';
  end if;
  update public.profiles
  set approval_status = p_status,
      approved = (p_status = 'approved'),
      is_admin = case when p_status = 'rejected' then false else is_admin end,
      approval_reason = case when p_status = 'rejected' then btrim(p_reason) else null end
  where user_id = p_user_id;
  if not found then raise exception 'account not found'; end if;
end $$;
revoke all on function public.decide_user_access(uuid,text,text) from public, anon;
grant execute on function public.decide_user_access(uuid,text,text) to authenticated;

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
  where id = p_request_id and status = 'pending'
  for update;
  if not found then raise exception 'request is no longer pending'; end if;

  if p_action = 'send_back' then
    update public.change_requests set status='needs_changes', decided_at=now(),
      decided_by=auth.uid(), decision_reason=btrim(p_reason)
    where id=p_request_id;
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
    if c.old_row is null then
      insert into public.transactions select n.*;
    else
      update public.transactions set type=n.type, amount=n.amount, txn_date=n.txn_date, notes=n.notes,
        category=n.category, subcategory=n.subcategory, employee_uid=n.employee_uid, employee_name=n.employee_name,
        source=n.source, source_employee_uid=n.source_employee_uid, source_employee_name=n.source_employee_name,
        vendor_id=n.vendor_id, vendor=n.vendor, invoice_number=n.invoice_number,
        vat_amount=n.vat_amount, vendor_trn=n.vendor_trn, recorded_by=n.recorded_by,
        attachments=n.attachments, deleted_at=n.deleted_at
      where user_id=c.user_id and uid=c.uid;
    end if;
  end if;
  update public.change_requests set status=case when p_action='approve' then 'approved' else p_action end,
    decided_at=now(), decided_by=auth.uid(),
    decision_reason=nullif(btrim(p_reason), ''),
    new_row=case when p_action='approve' then to_jsonb(n) else new_row end
  where id=p_request_id;
end $$;
revoke all on function public.decide_change_request(bigint,text,text,jsonb) from public, anon;
grant execute on function public.decide_change_request(bigint,text,text,jsonb) to authenticated;

create or replace function public.decide_change(req bigint, ok boolean, p_reason text default null)
returns void language plpgsql security definer set search_path=public as $$
begin
  perform public.decide_change_request(req, case when ok then 'approve' else 'reject' end, p_reason, null);
end $$;
revoke all on function public.decide_change(bigint,boolean,text) from public, anon;
grant execute on function public.decide_change(bigint,boolean,text) to authenticated;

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
    when 'transfer' then -t.amount else 0 end), 0)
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
