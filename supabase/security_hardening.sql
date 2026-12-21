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

create or replace function public.guard_txn()
returns trigger language plpgsql security definer set search_path=public as $$
begin
 if auth.uid() is null or public.is_admin() then return new; end if;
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
