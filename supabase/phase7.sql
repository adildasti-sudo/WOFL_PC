-- Phase 7: safe receipt archiving, and kitchen item lines enforced by the database.
-- Run after phase6.sql and BEFORE releasing the matching app; safe to run again.
-- If you ever rerun an older file, rerun every file after it too (this one last),
-- because older files put back older triggers and functions.

-- 1. Archiving a receipt must not be refused by today's spending rules.
-- The attachment list with the "archived" flag ignored.
create or replace function public.receipt_files(p jsonb) returns jsonb
language sql immutable set search_path=public as $$
  select coalesce(jsonb_agg(a - 'archived' order by n), '[]'::jsonb)
  from jsonb_array_elements(coalesce(p, '[]'::jsonb)) with ordinality x(a, n)
$$;

drop trigger if exists a_enforce_company_spending_policies on public.transactions;
drop trigger if exists a_enforce_company_spending_policies_upd on public.transactions;
create trigger a_enforce_company_spending_policies before insert on public.transactions
  for each row execute function public.enforce_company_spending_policies();
create trigger a_enforce_company_spending_policies_upd before update on public.transactions
  for each row when (
    (to_jsonb(old) - 'attachments' - 'updated_at') is distinct from (to_jsonb(new) - 'attachments' - 'updated_at')
    or public.receipt_files(old.attachments) is distinct from public.receipt_files(new.attachments))
  execute function public.enforce_company_spending_policies();

-- 2. Once a receipt is archived its file is gone, so a stale phone or an older
-- approval request must not clear the flag. Runs before the other triggers.
create or replace function public.keep_receipts_archived() returns trigger
language plpgsql set search_path=public as $$
begin
  select coalesce(jsonb_agg(
    case when exists(select 1 from jsonb_array_elements(coalesce(old.attachments, '[]'::jsonb)) o
        where o->>'path' = a->>'path' and o->>'archived' = 'true')
      then a || '{"archived": true}'::jsonb else a end order by n), '[]'::jsonb)
    into new.attachments
  from jsonb_array_elements(coalesce(new.attachments, '[]'::jsonb)) with ordinality x(a, n);
  return new;
end $$;
drop trigger if exists a_0_keep_receipts_archived on public.transactions;
create trigger a_0_keep_receipts_archived before update on public.transactions
  for each row execute function public.keep_receipts_archived();
drop trigger if exists a_0_keep_receipts_archived on public.reimbursement_claims;
create trigger a_0_keep_receipts_archived before update on public.reimbursement_claims
  for each row execute function public.keep_receipts_archived();

-- 3. Mark receipts archived on the current row, under a row lock, so receipts
-- added after the ZIP was prepared are kept.
create or replace function public.archive_transaction_receipts(p_user uuid, p_uid uuid, p_paths jsonb)
returns void language plpgsql security definer set search_path=public as $$
declare current_files jsonb;
begin
  if not public.is_admin() then raise exception 'admin only'; end if;
  if jsonb_typeof(p_paths) is distinct from 'array' then raise exception 'Invalid receipt list'; end if;
  select attachments into current_files from public.transactions where user_id = p_user and uid = p_uid for update;
  if not found then raise exception 'Entry not found'; end if;
  if exists(select 1 from jsonb_array_elements_text(p_paths) r(path)
    where not exists(select 1 from jsonb_array_elements(current_files) a where a->>'path' = r.path)) then
    raise exception 'A receipt changed since the archive was prepared. Prepare it again.';
  end if;
  update public.transactions set attachments = (
    select coalesce(jsonb_agg(case when p_paths ? (a->>'path') then a || '{"archived": true}'::jsonb else a end order by n), '[]'::jsonb)
    from jsonb_array_elements(current_files) with ordinality x(a, n))
  where user_id = p_user and uid = p_uid;
end $$;
revoke all on function public.archive_transaction_receipts(uuid, uuid, jsonb) from public, anon;
grant execute on function public.archive_transaction_receipts(uuid, uuid, jsonb) to authenticated;

-- 4. Staff cannot skip kitchen item lines by calling the API directly. An entry
-- that already exists with the same category and lines is left alone, and admin
-- approvals of older requests are not blocked.
create or replace function public.check_line_items() returns trigger language plpgsql security definer set search_path=public as $$
declare typed_ok boolean := auth.uid() is not null and not public.is_admin() and new.type='expense';
begin
  if typed_ok and new.deleted_at is null and coalesce(new.category,'') ilike '%kitchen%'
    and jsonb_array_length(new.line_items)=0
    and not exists(select 1 from transactions t where t.user_id=new.user_id and t.uid=new.uid
      and t.category is not distinct from new.category and t.line_items=new.line_items)
  then raise exception 'Kitchen expenses require item lines'; end if;
  if jsonb_array_length(new.line_items)=0 then return new; end if;
  if tg_op='UPDATE' and (new.line_items,new.amount,new.vat_amount) is not distinct from (old.line_items,old.amount,old.vat_amount) then return new; end if;
  if exists(select 1 from jsonb_array_elements(new.line_items) l where coalesce((l->>'qty')::numeric,0)<=0 or coalesce((l->>'price')::numeric,-1)<0
    or not (exists(select 1 from items i where i.id=(l->>'itemId')::uuid and i.status='approved')
      or (typed_ok and l->>'itemId' is null and btrim(coalesce(l->>'name',''))<>'')))
  then raise exception 'Item lines need an approved item, quantity and price'; end if;
  if abs((select sum(round((l->>'qty')::numeric*(l->>'price')::numeric,2)) from jsonb_array_elements(new.line_items) l)+coalesce(new.vat_amount,0)-new.amount)>0.01 then
    raise exception 'Item lines plus VAT must equal the amount'; end if;
  return new;
end $$;
