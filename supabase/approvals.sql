-- Run once in Supabase SQL Editor. Staff edits/deletes wait for admin approval.
create table if not exists public.change_requests(
 id bigint generated always as identity primary key,
 user_id uuid not null, uid uuid not null, old_row jsonb, new_row jsonb not null,
 status text not null default 'pending', created_at timestamptz not null default now(),
 decided_at timestamptz, decided_by uuid, decision_reason text);
alter table public.change_requests alter column old_row drop not null;
alter table public.change_requests add column if not exists decided_by uuid;
alter table public.change_requests add column if not exists decision_reason text;
create unique index if not exists cr_one on public.change_requests(user_id,uid) where status='pending';
alter table public.change_requests enable row level security;
drop policy if exists cr_read on public.change_requests;
create policy cr_read on public.change_requests for select to authenticated using (user_id=auth.uid() or public.is_admin());

create or replace function public.guard_txn() returns trigger language plpgsql security definer set search_path=public as $$
begin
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
 if (new.type,new.amount,new.txn_date,new.notes,new.category,new.subcategory,new.employee_uid,new.employee_name,new.source,new.source_employee_uid,new.source_employee_name,new.recorded_by,new.deleted_at is null)
    is not distinct from
    (old.type,old.amount,old.txn_date,old.notes,old.category,old.subcategory,old.employee_uid,old.employee_name,old.source,old.source_employee_uid,old.source_employee_name,old.recorded_by,old.deleted_at is null)
    and not exists(select 1 from jsonb_array_elements(old.attachments) o where not exists(
      select 1 from jsonb_array_elements(new.attachments) n where n->>'id'=o->>'id'))
 then return new; end if;
 insert into change_requests(user_id,uid,old_row,new_row) values(old.user_id,old.uid,to_jsonb(old),to_jsonb(new))
 on conflict(user_id,uid) where status='pending' do update set new_row=excluded.new_row, created_at=now();
 return old; -- keep the approved version; the phone downloads it again
end $$;
drop trigger if exists guard_transactions on public.transactions;
create trigger guard_transactions before insert or update on public.transactions for each row execute function public.guard_txn();

drop function if exists public.decide_change(bigint,boolean);
create or replace function public.decide_change(req bigint, ok boolean, p_reason text default null)
returns void language plpgsql security definer set search_path=public as $$
declare c change_requests; n transactions;
begin
 if not public.is_admin() then raise exception 'admin only'; end if;
 if not ok and nullif(btrim(p_reason),'') is null then raise exception 'rejection reason required'; end if;
 select * into c from change_requests where id=req and status='pending' for update;
 if not found then raise exception 'already decided'; end if;
 if ok then
  n:=jsonb_populate_record(null::transactions,c.new_row);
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

-- staff can't remove a receipt photo while an entry still uses it
drop policy if exists receipts_delete on storage.objects;
create policy receipts_delete on storage.objects for delete to authenticated using (bucket_id='receipts' and (public.is_admin()
 or ((storage.foldername(name))[1]=auth.uid()::text and not exists(
   select 1 from public.transactions t, jsonb_array_elements(t.attachments) a where t.user_id=auth.uid() and a->>'path'=storage.objects.name))));

grant select on public.change_requests to authenticated;

-- Append-only transaction history. Clients can read it only as administrators;
-- writes are performed by the trigger, not through the public API.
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
