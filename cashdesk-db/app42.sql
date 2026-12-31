-- WOFL ERP legacy record control.
-- Posted Cash Desk records are voided with a reason instead of being deleted.

begin;

alter table public.cd_sales
  add column if not exists voided_at timestamptz,
  add column if not exists voided_by uuid references auth.users(id) on delete set null,
  add column if not exists void_reason text;
alter table public.cd_bank
  add column if not exists voided_at timestamptz,
  add column if not exists voided_by uuid references auth.users(id) on delete set null,
  add column if not exists void_reason text;
alter table public.cd_bills
  add column if not exists voided_at timestamptz,
  add column if not exists voided_by uuid references auth.users(id) on delete set null,
  add column if not exists void_reason text;
alter table public.cd_cheques
  add column if not exists voided_at timestamptz,
  add column if not exists voided_by uuid references auth.users(id) on delete set null,
  add column if not exists void_reason text;

create index if not exists cd_sales_active_idx on public.cd_sales (voided_at, day, id);
create index if not exists cd_bank_active_idx on public.cd_bank (voided_at, day, id);
create index if not exists cd_bills_active_idx on public.cd_bills (voided_at, day, id);
create index if not exists cd_cheques_active_idx on public.cd_cheques (voided_at, day, id);

create or replace function public.cd_void_entries(p_table text, p_ids bigint[], p_reason text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  table_name text := lower(trim(p_table));
  actor uuid := auth.uid();
  entry_id bigint;
  changed integer := 0;
  affected integer := 0;
  old_ref text;
  old_type text;
begin
  if not public.is_cashdesk_admin() then
    raise exception 'Only a Cash Desk administrator may void legacy records.' using errcode = '42501';
  end if;
  if nullif(trim(p_reason), '') is null then
    raise exception 'Enter a reason for voiding the selected record(s).' using errcode = '22023';
  end if;
  if table_name not in ('cd_sales', 'cd_bank', 'cd_bills', 'cd_cheques') then
    raise exception 'This record type cannot be voided from Cash Desk.' using errcode = '22023';
  end if;
  if coalesce(cardinality(p_ids), 0) = 0 then
    raise exception 'Select at least one record to void.' using errcode = '22023';
  end if;

  foreach entry_id in array p_ids loop
    if table_name = 'cd_sales' then
      execute 'select deposit_ref from public.cd_sales where id = $1 and voided_at is null'
        into old_ref using entry_id;
      if old_ref is not null then
        raise exception 'A deposited sale cannot be voided. Void its deposit first.' using errcode = '22023';
      end if;
    elsif table_name = 'cd_bank' then
      execute 'select ref, type from public.cd_bank where id = $1 and voided_at is null'
        into old_ref, old_type using entry_id;
      if old_type = 'Cash deposit' and old_ref is not null then
        execute 'update public.cd_sales set deposit_ref = null where deposit_ref = $1 and voided_at is null' using old_ref;
      end if;
      if to_regclass('fin.bill_payment_allocations') is not null and exists (
        select 1 from fin.bill_payment_allocations a
        where a.bank_id = entry_id and a.status <> 'void'
      ) then
        raise exception 'Void the linked vendor payment allocation before voiding this bank entry.' using errcode = '22023';
      end if;
    elsif table_name = 'cd_cheques' then
      if to_regclass('fin.bill_payment_allocations') is not null and exists (
        select 1 from fin.bill_payment_allocations a
        where a.cheque_id = entry_id and a.status <> 'void'
      ) then
        raise exception 'Void the linked vendor payment allocation before voiding this cheque.' using errcode = '22023';
      end if;
    end if;

    execute format('update public.%I set voided_at = clock_timestamp(), voided_by = $1, void_reason = $2 where id = $3 and voided_at is null', table_name)
      using actor, trim(p_reason), entry_id;
    get diagnostics affected = row_count;
    if affected > 0 then
      changed := changed + 1;
      if to_regclass('core.audit_log') is not null then
        execute 'insert into core.audit_log(actor_user_id, action, entity_schema, entity_table, entity_id, metadata)
                 values ($1, ''VOID'', ''public'', $2, $3::text, jsonb_build_object(''reason'', $4))'
          using actor, table_name, entry_id, trim(p_reason);
      end if;
    end if;
  end loop;
  return changed;
end;
$$;

revoke all on function public.cd_void_entries(text, bigint[], text) from public, anon;
grant execute on function public.cd_void_entries(text, bigint[], text) to authenticated;

commit;
