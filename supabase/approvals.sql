-- Run once in Supabase SQL Editor. Staff edits/deletes wait for admin approval.
create table if not exists public.change_requests(
 id bigint generated always as identity primary key,
 user_id uuid not null, uid uuid not null, old_row jsonb not null, new_row jsonb not null,
 status text not null default 'pending', created_at timestamptz not null default now(), decided_at timestamptz);
create unique index if not exists cr_one on public.change_requests(user_id,uid) where status='pending';
alter table public.change_requests enable row level security;
drop policy if exists cr_read on public.change_requests;
create policy cr_read on public.change_requests for select to authenticated using (user_id=auth.uid() or public.is_admin());

create or replace function public.guard_txn() returns trigger language plpgsql security definer set search_path=public as $$
begin
 if auth.uid() is null or public.is_admin() then return new; end if;
 if (new.type,new.amount,new.txn_date,new.notes,new.category,new.subcategory,new.employee_uid,new.source,new.source_employee_uid,new.deleted_at is null)
    is not distinct from
    (old.type,old.amount,old.txn_date,old.notes,old.category,old.subcategory,old.employee_uid,old.source,old.source_employee_uid,old.deleted_at is null)
    and not exists(select 1 from jsonb_array_elements(old.attachments) o where not exists(
      select 1 from jsonb_array_elements(new.attachments) n where n->>'id'=o->>'id'))
 then return new; end if;
 insert into change_requests(user_id,uid,old_row,new_row) values(old.user_id,old.uid,to_jsonb(old),to_jsonb(new))
 on conflict(user_id,uid) where status='pending' do update set new_row=excluded.new_row, created_at=now();
 return old; -- keep the approved version; the phone downloads it again
end $$;
drop trigger if exists guard_transactions on public.transactions;
create trigger guard_transactions before update on public.transactions for each row execute function public.guard_txn();

create or replace function public.decide_change(req bigint, ok boolean) returns void language plpgsql security definer set search_path=public as $$
declare c change_requests; n transactions;
begin
 if not public.is_admin() then raise exception 'admin only'; end if;
 select * into c from change_requests where id=req and status='pending' for update;
 if not found then raise exception 'already decided'; end if;
 if ok then
  n:=jsonb_populate_record(null::transactions,c.new_row);
  update transactions set type=n.type,amount=n.amount,txn_date=n.txn_date,notes=n.notes,category=n.category,subcategory=n.subcategory,
   employee_uid=n.employee_uid,employee_name=n.employee_name,source=n.source,source_employee_uid=n.source_employee_uid,
   source_employee_name=n.source_employee_name,attachments=n.attachments,deleted_at=n.deleted_at
  where user_id=c.user_id and uid=c.uid;
 end if;
 update change_requests set status=case when ok then 'approved' else 'rejected' end, decided_at=now() where id=req;
end $$;
revoke all on function public.decide_change(bigint,boolean) from public,anon;
grant execute on function public.decide_change(bigint,boolean) to authenticated;

-- staff can't remove a receipt photo while an entry still uses it
drop policy if exists receipts_delete on storage.objects;
create policy receipts_delete on storage.objects for delete to authenticated using (bucket_id='receipts' and (public.is_admin()
 or ((storage.foldername(name))[1]=auth.uid()::text and not exists(
   select 1 from public.transactions t, jsonb_array_elements(t.attachments) a where t.user_id=auth.uid() and a->>'path'=storage.objects.name))));

grant select on public.change_requests to authenticated;
