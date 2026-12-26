-- Fixes for stages 1-4. Run ONCE, after app4.sql.
alter table public.cd_cheques add column if not exists bill_refs text;

-- a banked cash sale cannot be deleted, or its cash, date or branch changed, until the deposit is removed
create or replace function public.cd_lock_deposited() returns trigger language plpgsql set search_path = '' as $$
begin
  if old.deposit_ref is not null and (tg_op = 'DELETE' or (new.deposit_ref is not null
     and (new.amounts->'CASH' is distinct from old.amounts->'CASH' or new.day <> old.day or new.branch <> old.branch)))
  then raise exception 'This cash is already deposited. Delete the deposit in Bank first.'; end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;
drop trigger if exists cd_sales_lock on public.cd_sales;
create trigger cd_sales_lock before update or delete on public.cd_sales for each row execute function public.cd_lock_deposited();
