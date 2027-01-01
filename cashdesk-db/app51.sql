-- Output VAT split for legacy Cash Desk sales journals.
-- Keep app49.sql intact: it owns the editable vendor-bill RPC. This migration
-- adds the VAT control account, backfills existing posted sales, and attaches
-- a deferred trigger for future sales journals.

begin;

insert into acct.accounts(code, name, account_type, normal_balance, source_category)
values ('ERP-220000', 'Output VAT Payable', 'liability', 'credit', 'ERP:output_vat')
on conflict (code) do nothing;

create or replace function fin.split_sales_vat(p_entry uuid)
returns void
language plpgsql
security definer
set search_path = fin, acct, core, public
as $$
declare
  e acct.journal_entries;
  a acct.journal_entries;
  vat_account uuid;
  total numeric(14,2);
begin
  select * into e
    from acct.journal_entries
   where id = p_entry and status = 'posted' and source_table = 'cd_sales';
  if not found then return; end if;
  if exists (select 1 from acct.journal_entries where source_table = 'vat_split' and source_id = e.id::text and status <> 'void') then return; end if;
  if exists (select 1 from acct.fiscal_periods where id = e.period_id and status <> 'open') then return; end if;

  select coalesce(sum(round(l.credit * 5 / 105, 2)), 0)
    into total
    from acct.journal_lines l
    join acct.accounts c on c.id = l.account_id
   where l.journal_entry_id = e.id and c.account_type = 'revenue';
  if total <= 0 then return; end if;
  select id into vat_account from acct.accounts where code = 'ERP-220000';

  insert into acct.journal_entries(entry_no, entry_date, branch_id, period_id, description, source_schema, source_table, source_id, status, posted_at, posted_by, created_by)
  values (acct.next_entry_no(e.entry_date), e.entry_date, e.branch_id, e.period_id, 'Output VAT on ' || e.entry_no, 'cashdesk', 'vat_split', e.id::text, 'posted', clock_timestamp(), e.posted_by, e.created_by)
  returning * into a;
  insert into acct.journal_lines(journal_entry_id, line_no, account_id, branch_id, memo, debit, credit)
  select a.id, row_number() over (order by l.line_no), l.account_id, l.branch_id, 'VAT out of ' || l.memo, round(l.credit * 5 / 105, 2), 0
    from acct.journal_lines l
    join acct.accounts c on c.id = l.account_id
   where l.journal_entry_id = e.id and c.account_type = 'revenue' and round(l.credit * 5 / 105, 2) > 0;
  insert into acct.journal_lines(journal_entry_id, line_no, account_id, branch_id, memo, debit, credit)
  select a.id, coalesce(max(line_no), 0) + 1, vat_account, e.branch_id, 'Output VAT', 0, total
    from acct.journal_lines where journal_entry_id = a.id;
end;
$$;
revoke all on function fin.split_sales_vat(uuid) from public, anon, authenticated;

create or replace function fin.sales_vat_trigger()
returns trigger
language plpgsql
security definer
set search_path = fin, acct, core, public
as $$
begin
  if tg_op = 'INSERT' then
    perform fin.split_sales_vat(new.id);
  elsif new.status = 'void' and old.status <> 'void' then
    update acct.journal_entries
       set status = 'void', voided_at = clock_timestamp(), voided_by = new.voided_by, void_reason = 'Sales journal voided'
     where source_table = 'vat_split' and source_id = new.id::text and status = 'posted';
  end if;
  return null;
end;
$$;
revoke all on function fin.sales_vat_trigger() from public, anon, authenticated;

drop trigger if exists sales_vat_split on acct.journal_entries;
create constraint trigger sales_vat_split
after insert on acct.journal_entries
deferrable initially deferred
for each row when (new.source_table = 'cd_sales')
execute function fin.sales_vat_trigger();

drop trigger if exists sales_vat_void on acct.journal_entries;
create trigger sales_vat_void
after update of status on acct.journal_entries
for each row when (new.source_table = 'cd_sales')
execute function fin.sales_vat_trigger();

select fin.split_sales_vat(id)
  from acct.journal_entries
 where source_table = 'cd_sales' and status = 'posted'
 order by entry_date;

commit;
