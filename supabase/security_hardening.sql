-- Run once in Supabase SQL Editor after schema.sql and approvals.sql.
-- Safe to re-run. New sign-ups using the known example code will require
-- manual approval; any custom invite code is left unchanged.
update public.app_config
set value = ''
where key = 'invite_code' and value = 'CHANGE-ME-1234';

-- Revoke old delete/replace policies. No transaction or employee hard-delete
-- policy is recreated; receipt objects cannot be overwritten by clients.
drop policy if exists transactions_admin_delete on public.transactions;
drop policy if exists employees_admin_delete on public.employees;
drop policy if exists receipts_update on storage.objects;

create table if not exists public.change_requests(
 id bigint generated always as identity primary key,
 user_id uuid not null, uid uuid not null, old_row jsonb, new_row jsonb not null,
 status text not null default 'pending', created_at timestamptz not null default now(),
 decided_at timestamptz, decided_by uuid, decision_reason text
);
alter table public.change_requests alter column old_row drop not null;
alter table public.change_requests add column if not exists decided_by uuid;
alter table public.change_requests add column if not exists decision_reason text;
create unique index if not exists cr_one on public.change_requests(user_id,uid) where status='pending';
alter table public.change_requests enable row level security;
drop policy if exists cr_read on public.change_requests;
create policy cr_read on public.change_requests for select to authenticated using (user_id=auth.uid() or public.is_admin());
grant select on public.change_requests to authenticated;

create table if not exists public.employee_account_links(
 employee_uid uuid primary key,
 linked_user_id uuid not null unique references auth.users(id) on delete cascade,
 updated_at timestamptz not null default now()
);
alter table public.employee_account_links enable row level security;
revoke all on public.employee_account_links from public,anon,authenticated;
grant select,insert,update,delete on public.employee_account_links to authenticated;
drop policy if exists employee_account_links_admin_manage on public.employee_account_links;
create policy employee_account_links_admin_manage on public.employee_account_links
 for all to authenticated using (public.is_admin()) with check (public.is_admin());

create table if not exists public.cash_transfer_requests(
 id bigint generated always as identity primary key,
 sender_user_id uuid not null references auth.users(id) on delete cascade,
 sender_uid uuid not null,
 receiver_user_id uuid not null references auth.users(id) on delete cascade,
 receiver_uid uuid not null default gen_random_uuid(),
 details jsonb not null,
 status text not null default 'pending'
  check(status in ('pending','processing','confirmed','rejected','cancelled')),
 created_at timestamptz not null default now(),
 decided_at timestamptz,
 decided_by uuid,
 decision_reason text,
 unique(sender_user_id,sender_uid),
 unique(receiver_user_id,receiver_uid)
);
alter table public.cash_transfer_requests enable row level security;
revoke all on public.cash_transfer_requests from public, anon, authenticated;
grant select on public.cash_transfer_requests to authenticated;
drop policy if exists cash_transfer_requests_participant_read on public.cash_transfer_requests;
create policy cash_transfer_requests_participant_read on public.cash_transfer_requests
 for select to authenticated using (
  sender_user_id=auth.uid() or receiver_user_id=auth.uid() or public.is_admin()
 );

create table if not exists public.month_closures(
 closed_month date primary key check (closed_month=date_trunc('month',closed_month)::date),
 closing_balance numeric(14,2) not null,
 closed_by uuid not null references auth.users(id),
 closed_at timestamptz not null default now()
);
alter table public.month_closures enable row level security;
drop policy if exists month_closures_admin_read on public.month_closures;
create policy month_closures_admin_read on public.month_closures for select to authenticated using (public.is_admin());
grant select on public.month_closures to authenticated;

create or replace function public.prevent_closed_period_changes()
returns trigger language plpgsql security definer set search_path=public as $$
declare locked_through date;
begin
 select (closed_month + interval '1 month' - interval '1 day')::date into locked_through
 from public.month_closures order by closed_month desc limit 1;
 if locked_through is null then
  if tg_op = 'DELETE' then return old; else return new; end if;
 end if;
 if (tg_op = 'INSERT' and new.txn_date <= locked_through)
   or (tg_op = 'UPDATE' and (old.txn_date <= locked_through or new.txn_date <= locked_through))
   or (tg_op = 'DELETE' and old.txn_date <= locked_through) then
  raise exception 'Transactions dated on or before % are locked after month close', locked_through;
 end if;
 if tg_op = 'DELETE' then return old; else return new; end if;
end $$;
drop trigger if exists a_guard_closed_month on public.transactions;
create trigger a_guard_closed_month before insert or update or delete on public.transactions
 for each row execute function public.prevent_closed_period_changes();

create or replace function public.close_month(p_month date)
returns table(closed_month date, closing_balance numeric, closed_at timestamptz)
language plpgsql security definer set search_path=public as $$
declare v_latest date;
begin
 if not public.is_admin() then raise exception 'admin only'; end if;
 if p_month is null or p_month<>date_trunc('month',p_month)::date then
  raise exception 'Choose the first day of a month';
 end if;
 if p_month>=date_trunc('month',current_date)::date then
  raise exception 'Only a completed month can be closed';
 end if;
 lock table public.transactions in share row exclusive mode;
 lock table public.reimbursement_claims in share row exclusive mode;
 select max(c.closed_month) into v_latest from public.month_closures c;
 if v_latest is not null and p_month<=v_latest then
  raise exception 'Choose a month later than the most recently closed month (%)', v_latest;
 end if;
 if exists(select 1 from public.change_requests r
   where r.status='pending' and (r.new_row->>'txn_date')::date<(p_month+interval '1 month')::date) then
  raise exception 'Resolve pending transaction approvals before closing this month';
 end if;
 if exists(select 1 from public.cash_transfer_requests r
   where r.status='pending' and (r.details->>'txn_date')::date<(p_month+interval '1 month')::date) then
  raise exception 'Resolve pending transfer confirmations before closing this month';
 end if;
 if exists(select 1 from public.reimbursement_claims r
   where r.status in ('submitted','approved') and r.expense_date<(p_month+interval '1 month')::date) then
  raise exception 'Resolve reimbursement claims before closing this month';
 end if;
 select coalesce(sum(case t.type when 'received' then t.amount when 'expense' then -t.amount when 'transfer' then -t.amount else 0 end),0)
 into closing_balance
 from public.transactions t
 where t.deleted_at is null and t.txn_date<(p_month+interval '1 month')::date
  and not (t.type='received' and t.source='transfer');
 insert into public.month_closures(closed_month,closing_balance,closed_by)
 values(p_month,closing_balance,auth.uid())
 returning month_closures.closed_month,month_closures.closing_balance,month_closures.closed_at
 into closed_month,closing_balance,closed_at;
 return next;
end $$;
revoke all on function public.close_month(date) from public,anon;
grant execute on function public.close_month(date) to authenticated;

create or replace function public.guard_txn()
returns trigger language plpgsql security definer set search_path=public as $$
declare
 v_receiver uuid;
begin
 if tg_op='INSERT' and new.type='transfer' then
  if exists(select 1 from public.cash_transfer_requests r
    where r.sender_user_id=new.user_id and r.sender_uid=new.uid and r.status='processing') then
   return new;
  end if;
  select l.linked_user_id into v_receiver
  from public.employee_account_links l where l.employee_uid=new.employee_uid;
  if found then
   if v_receiver=new.user_id then raise exception 'Choose a different account to receive this transfer'; end if;
   if not exists(select 1 from public.profiles p where p.user_id=v_receiver and p.approved) then
    raise exception 'The linked account is not approved to receive transfers';
   end if;
   insert into public.cash_transfer_requests as pending_request(sender_user_id,sender_uid,receiver_user_id,details)
   values(new.user_id,new.uid,v_receiver,to_jsonb(new))
   on conflict(sender_user_id,sender_uid) do update
    set details=excluded.details,created_at=now()
    where pending_request.status='pending';
   return null;
  end if;
 end if;
 if auth.uid() is null or public.is_admin() then return new; end if;
 if tg_op = 'INSERT' then
  if new.type = 'expense' then
   insert into public.change_requests(user_id,uid,old_row,new_row)
   values(new.user_id,new.uid,null,to_jsonb(new))
   on conflict(user_id,uid) where status='pending'
   do update set new_row=excluded.new_row, created_at=now();
   return null;
  end if;
  return new;
 end if;
 if (new.type,new.amount,new.txn_date,new.notes,new.category,new.subcategory,
     new.employee_uid,new.employee_name,new.source,new.source_employee_uid,
     new.source_employee_name,new.recorded_by,new.deleted_at is null)
    is not distinct from
    (old.type,old.amount,old.txn_date,old.notes,old.category,old.subcategory,
     old.employee_uid,old.employee_name,old.source,old.source_employee_uid,
     old.source_employee_name,old.recorded_by,old.deleted_at is null)
    and not exists(
      select 1 from jsonb_array_elements(old.attachments) o
      where not exists(
        select 1 from jsonb_array_elements(new.attachments) n where n->>'id'=o->>'id'
      )
    )
 then return new; end if;
 insert into public.change_requests(user_id,uid,old_row,new_row)
 values(old.user_id,old.uid,to_jsonb(old),to_jsonb(new))
 on conflict(user_id,uid) where status='pending'
 do update set new_row=excluded.new_row, created_at=now();
 return old;
end $$;
drop trigger if exists guard_transactions on public.transactions;
create trigger guard_transactions before insert or update on public.transactions
 for each row execute function public.guard_txn();

create or replace function public.decide_cash_transfer(p_request_id bigint,p_accept boolean,p_reason text default null)
returns void language plpgsql security definer set search_path=public as $$
declare r public.cash_transfer_requests; sender_row public.transactions;
begin
 if p_accept is null then raise exception 'Choose whether the transfer was received'; end if;
 select * into r from public.cash_transfer_requests
  where id=p_request_id and receiver_user_id=auth.uid() and status='pending'
  for update;
 if not found then raise exception 'Transfer is no longer waiting for confirmation'; end if;
 if not p_accept and nullif(btrim(p_reason),'') is null then raise exception 'Please include a reason for declining the transfer'; end if;
 if p_accept then
  update public.cash_transfer_requests set status='processing'
   where id=p_request_id;
  sender_row:=jsonb_populate_record(null::public.transactions,r.details);
  insert into public.transactions select sender_row.*;
  insert into public.transactions(
   user_id,uid,type,amount,txn_date,notes,source,source_employee_name,recorded_by,attachments
  ) values(
   r.receiver_user_id,r.receiver_uid,'received',(r.details->>'amount')::numeric,
   (r.details->>'txn_date')::date,
   coalesce(nullif(r.details->>'notes',''),'Cash transfer received'),
   'transfer',coalesce(nullif(r.details->>'recorded_by',''), 'Team member'),
   'Transfer from '||coalesce(nullif(r.details->>'recorded_by',''),'team member'),'[]'::jsonb
  );
 end if;
 update public.cash_transfer_requests set
  status=case when p_accept then 'confirmed' else 'rejected' end,
  decided_at=now(),decided_by=auth.uid(),decision_reason=nullif(btrim(p_reason),'')
 where id=p_request_id;
end $$;
revoke all on function public.decide_cash_transfer(bigint,boolean,text) from public,anon;
grant execute on function public.decide_cash_transfer(bigint,boolean,text) to authenticated;

create or replace function public.cancel_cash_transfer(p_sender_uid uuid)
returns void language plpgsql security definer set search_path=public as $$
begin
 update public.cash_transfer_requests set status='cancelled',decided_at=now(),
  decided_by=auth.uid(),decision_reason='Cancelled by sender'
 where sender_user_id=auth.uid() and sender_uid=p_sender_uid and status='pending';
end $$;
revoke all on function public.cancel_cash_transfer(uuid) from public,anon;
grant execute on function public.cancel_cash_transfer(uuid) to authenticated;

drop function if exists public.decide_change(bigint,boolean);
create or replace function public.decide_change(req bigint, ok boolean, p_reason text default null)
returns void language plpgsql security definer set search_path=public as $$
declare c change_requests; n transactions;
begin
 if not public.is_admin() then raise exception 'admin only'; end if;
 if not ok and nullif(btrim(p_reason),'') is null then raise exception 'rejection reason required'; end if;
 select * into c from public.change_requests where id=req and status='pending' for update;
 if not found then raise exception 'already decided'; end if;
 if ok then
  n:=jsonb_populate_record(null::public.transactions,c.new_row);
  if c.old_row is null then
   insert into public.transactions select n.*;
  else
   update public.transactions set type=n.type,amount=n.amount,txn_date=n.txn_date,notes=n.notes,category=n.category,subcategory=n.subcategory,
    employee_uid=n.employee_uid,employee_name=n.employee_name,source=n.source,source_employee_uid=n.source_employee_uid,
    source_employee_name=n.source_employee_name,recorded_by=n.recorded_by,attachments=n.attachments,deleted_at=n.deleted_at
   where user_id=c.user_id and uid=c.uid;
  end if;
 end if;
 update public.change_requests set status=case when ok then 'approved' else 'rejected' end,
  decided_at=now(),decided_by=auth.uid(),decision_reason=nullif(btrim(p_reason),'') where id=req;
end $$;
revoke all on function public.decide_change(bigint,boolean,text) from public,anon;
grant execute on function public.decide_change(bigint,boolean,text) to authenticated;

create table if not exists public.transaction_audit(
 id bigint generated always as identity primary key,
 actor_user_id uuid,
 owner_user_id uuid not null,
 transaction_uid uuid not null,
 action text not null check(action in ('insert','update','delete')),
 old_row jsonb,
 new_row jsonb,
 recorded_at timestamptz not null default clock_timestamp()
);
create index if not exists transaction_audit_owner_time_idx
 on public.transaction_audit(owner_user_id, recorded_at desc);
alter table public.transaction_audit enable row level security;
revoke all on public.transaction_audit from public, anon, authenticated;
grant select on public.transaction_audit to authenticated;
drop policy if exists transaction_audit_admin_read on public.transaction_audit;
create policy transaction_audit_admin_read on public.transaction_audit
 for select to authenticated using (public.is_admin());

create or replace function public.audit_transaction_change()
returns trigger language plpgsql security definer set search_path=public as $$
begin
 if tg_op = 'INSERT' then
  insert into public.transaction_audit(actor_user_id,owner_user_id,transaction_uid,action,new_row)
  values(auth.uid(),new.user_id,new.uid,'insert',to_jsonb(new));
  return new;
 elsif tg_op = 'UPDATE' then
  if (to_jsonb(old) - 'updated_at') is distinct from (to_jsonb(new) - 'updated_at') then
   insert into public.transaction_audit(actor_user_id,owner_user_id,transaction_uid,action,old_row,new_row)
   values(auth.uid(),new.user_id,new.uid,'update',to_jsonb(old),to_jsonb(new));
  end if;
  return new;
 else
  insert into public.transaction_audit(actor_user_id,owner_user_id,transaction_uid,action,old_row)
  values(auth.uid(),old.user_id,old.uid,'delete',to_jsonb(old));
  return old;
 end if;
end $$;
revoke all on function public.audit_transaction_change() from public, anon, authenticated;
drop trigger if exists audit_transactions on public.transactions;
create trigger audit_transactions after insert or update or delete on public.transactions
 for each row execute function public.audit_transaction_change();

create table if not exists public.reimbursement_claims(
 id bigint generated always as identity primary key,
 uid uuid not null,
 claimant_user_id uuid not null references auth.users(id) on delete cascade,
 amount numeric(14,2) not null check(amount>0),
 expense_date date not null,
 category text not null,
 description text not null,
 attachments jsonb not null default '[]'::jsonb check(jsonb_typeof(attachments)='array'),
 status text not null default 'submitted'
  check(status in ('submitted','approved','rejected','paid','cancelled')),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 decided_at timestamptz,
 decided_by uuid,
 decision_reason text,
 paid_at timestamptz,
 paid_by uuid,
 payment_reference text,
 payment_txn_uid uuid not null default gen_random_uuid(),
 unique(claimant_user_id,uid)
);
alter table public.reimbursement_claims enable row level security;
revoke all on public.reimbursement_claims from public,anon,authenticated;
grant select on public.reimbursement_claims to authenticated;
drop policy if exists reimbursement_claims_participant_read on public.reimbursement_claims;
create policy reimbursement_claims_participant_read on public.reimbursement_claims
 for select to authenticated using(claimant_user_id=auth.uid() or public.is_admin());
create index if not exists reimbursement_claims_status_date_idx
 on public.reimbursement_claims(status,expense_date);
create or replace function public.touch_reimbursement_claim()
returns trigger language plpgsql set search_path=public as $$
begin
 new.updated_at:=now();
 return new;
end $$;
drop trigger if exists reimbursement_claim_updated on public.reimbursement_claims;
create trigger reimbursement_claim_updated before update on public.reimbursement_claims
 for each row execute function public.touch_reimbursement_claim();

create or replace function public.submit_reimbursement_claim(
 p_uid uuid,p_amount numeric,p_expense_date date,p_category text,p_description text,p_attachments jsonb default '[]'::jsonb
)
returns void language plpgsql security definer set search_path=public as $$
declare v_uid uuid:=auth.uid();
begin
 if v_uid is null or not exists(select 1 from public.profiles p where p.user_id=v_uid and p.approved) then
  raise exception 'An approved signed-in account is required to submit a claim';
 end if;
 if p_uid is null or p_amount is null or p_amount<=0 or p_expense_date is null or p_expense_date>current_date
   or nullif(btrim(p_category),'') is null or nullif(btrim(p_description),'') is null
   or char_length(btrim(p_category))>100 or char_length(btrim(p_description))>500
   or jsonb_typeof(coalesce(p_attachments,'[]'::jsonb))<>'array' then
  raise exception 'Complete the amount, date, category, description, and receipt details';
 end if;
 if exists(select 1 from jsonb_array_elements(coalesce(p_attachments,'[]'::jsonb)) a
   where coalesce(a->>'path','') not like v_uid::text||'/'||p_uid::text||'/%') then
  raise exception 'Receipt path does not belong to this claim';
 end if;
 lock table public.transactions in row exclusive mode;
 lock table public.reimbursement_claims in row exclusive mode;
 if exists(select 1 from public.month_closures m
   where p_expense_date<(m.closed_month+interval '1 month')::date) then
  raise exception 'The expense date is in a closed month';
 end if;
 insert into public.reimbursement_claims as current_claim(uid,claimant_user_id,amount,expense_date,category,description,attachments)
 values(p_uid,v_uid,p_amount,p_expense_date,btrim(p_category),btrim(p_description),coalesce(p_attachments,'[]'::jsonb))
 on conflict(claimant_user_id,uid) do update set
  amount=excluded.amount,expense_date=excluded.expense_date,category=excluded.category,
  description=excluded.description,attachments=excluded.attachments,updated_at=now()
 where current_claim.status='submitted';
end $$;
revoke all on function public.submit_reimbursement_claim(uuid,numeric,date,text,text,jsonb) from public,anon;
grant execute on function public.submit_reimbursement_claim(uuid,numeric,date,text,text,jsonb) to authenticated;

create or replace function public.decide_reimbursement_claim(p_claim_id bigint,p_approve boolean,p_reason text default null)
returns void language plpgsql security definer set search_path=public as $$
declare c public.reimbursement_claims;
begin
 if not public.is_admin() then raise exception 'admin only'; end if;
 if p_approve is null then raise exception 'Choose approve or reject'; end if;
 if not p_approve and (nullif(btrim(p_reason),'') is null or char_length(btrim(p_reason))>500) then
  raise exception 'Enter a rejection reason of 500 characters or fewer';
 end if;
 select * into c from public.reimbursement_claims where id=p_claim_id for update;
 if not found then raise exception 'Claim is no longer waiting for a decision'; end if;
 if (p_approve and c.status='approved') or
   (not p_approve and c.status='rejected' and c.decision_reason=btrim(p_reason)) then return; end if;
 if c.status<>'submitted' then raise exception 'Claim is no longer waiting for a decision'; end if;
 if exists(select 1 from public.month_closures m where c.expense_date<(m.closed_month+interval '1 month')::date) then
  raise exception 'This expense date is in a closed month';
 end if;
 update public.reimbursement_claims set status=case when p_approve then 'approved' else 'rejected' end,
  decided_at=now(),decided_by=auth.uid(),decision_reason=case when p_approve then null else btrim(p_reason) end
 where id=p_claim_id;
end $$;
revoke all on function public.decide_reimbursement_claim(bigint,boolean,text) from public,anon;
grant execute on function public.decide_reimbursement_claim(bigint,boolean,text) to authenticated;

create or replace function public.record_reimbursement_payment(p_claim_id bigint,p_reference text)
returns void language plpgsql security definer set search_path=public as $$
declare c public.reimbursement_claims; v_name text;
begin
 if not public.is_admin() then raise exception 'admin only'; end if;
 if nullif(btrim(p_reference),'') is null or char_length(btrim(p_reference))>200 then
  raise exception 'Enter a payment reference of 200 characters or fewer';
 end if;
 lock table public.transactions in row exclusive mode;
 select * into c from public.reimbursement_claims where id=p_claim_id for update;
 if not found then raise exception 'Reimbursement claim not found'; end if;
 if c.status='paid' and c.payment_reference=btrim(p_reference) then return; end if;
 if c.status<>'approved' then raise exception 'Only an approved claim can be marked paid'; end if;
 if exists(select 1 from public.month_closures m where c.expense_date<(m.closed_month+interval '1 month')::date) then
  raise exception 'This expense date is in a closed month';
 end if;
 select coalesce(nullif(s.profile->>'fullName',''),p.email,'Staff member') into v_name
 from public.profiles p left join public.user_settings s on s.user_id=p.user_id
 where p.user_id=c.claimant_user_id;
 insert into public.transactions(
  user_id,uid,type,amount,txn_date,notes,category,source,employee_name,recorded_by,attachments,deleted_at
 ) values(
  auth.uid(),c.payment_txn_uid,'expense',c.amount,c.expense_date,
  'Reimbursement to '||coalesce(v_name,'Staff member')||': '||c.description||' · Payment reference: '||btrim(p_reference),
  c.category,'reimbursement',v_name,'Reimbursement payment','[]'::jsonb,null
 );
 update public.reimbursement_claims set status='paid',paid_at=now(),paid_by=auth.uid(),payment_reference=btrim(p_reference)
 where id=p_claim_id;
end $$;
revoke all on function public.record_reimbursement_payment(bigint,text) from public,anon;
grant execute on function public.record_reimbursement_payment(bigint,text) to authenticated;

create or replace function public.cancel_reimbursement_claim(p_uid uuid)
returns boolean language plpgsql security definer set search_path=public as $$
declare changed integer; already_cancelled boolean;
begin
 update public.reimbursement_claims set status='cancelled',decided_at=now(),decided_by=auth.uid(),
  decision_reason='Cancelled by claimant',attachments='[]'::jsonb
 where claimant_user_id=auth.uid() and uid=p_uid and status='submitted';
 get diagnostics changed=row_count;
 if changed>0 then return true; end if;
 select exists(select 1 from public.reimbursement_claims
   where claimant_user_id=auth.uid() and uid=p_uid
    and status='cancelled' and decision_reason='Cancelled by claimant') into already_cancelled;
 return already_cancelled;
end $$;
revoke all on function public.cancel_reimbursement_claim(uuid) from public,anon;
grant execute on function public.cancel_reimbursement_claim(uuid) to authenticated;

create or replace function public.archive_reimbursement_receipts(p_claim_id bigint,p_attachment_ids jsonb)
returns void language plpgsql security definer set search_path=public as $$
declare c public.reimbursement_claims; updated_attachments jsonb;
begin
 if not public.is_admin() then raise exception 'admin only'; end if;
 if jsonb_typeof(p_attachment_ids)<>'array' then raise exception 'Invalid receipt list'; end if;
 select * into c from public.reimbursement_claims where id=p_claim_id for update;
 if not found then raise exception 'Reimbursement claim not found'; end if;
 if exists(select 1 from jsonb_array_elements_text(p_attachment_ids) requested(id)
   where not exists(select 1 from jsonb_array_elements(c.attachments) as saved(value)
     where saved.value->>'id'=requested.id)) then
  raise exception 'Receipt is no longer attached to this claim';
 end if;
 select coalesce(jsonb_agg(
   case when exists(select 1 from jsonb_array_elements_text(p_attachment_ids) requested(id)
      where requested.id=element.value->>'id')
      then element.value||jsonb_build_object('archived',true) else element.value end
 ),'[]'::jsonb) into updated_attachments
 from jsonb_array_elements(c.attachments) as element(value);
 update public.reimbursement_claims set attachments=updated_attachments where id=p_claim_id;
end $$;
revoke all on function public.archive_reimbursement_receipts(bigint,jsonb) from public,anon;
grant execute on function public.archive_reimbursement_receipts(bigint,jsonb) to authenticated;
