-- WOFL ERP vendor-bill posting.
-- Approved, receipt-matched bills post once to Accounts Payable. The function
-- creates and posts a balanced journal atomically; it never edits legacy bills.

begin;

insert into acct.accounts(code, name, account_type, normal_balance, source_category)
values
  ('ERP-210000', 'Trade Payables', 'liability', 'credit', 'ERP:trade_payables'),
  ('ERP-117000', 'Input VAT Recoverable', 'asset', 'debit', 'ERP:input_vat'),
  ('ERP-610000', 'Procurement Expense', 'expense', 'debit', 'ERP:procurement_expense')
on conflict (code) do update set name = excluded.name, account_type = excluded.account_type,
  normal_balance = excluded.normal_balance, source_category = excluded.source_category, active = true;

alter table procurement.vendor_bills
  add column if not exists posted_journal_id uuid references acct.journal_entries(id) on delete set null,
  add column if not exists posted_at timestamptz,
  add column if not exists posted_by uuid references auth.users(id) on delete set null;

create unique index if not exists acct_vendor_bill_posting_unique
  on acct.journal_entries(source_schema, source_table, source_id)
  where source_schema = 'procurement' and source_table = 'vendor_bills' and status <> 'void';

create or replace function acct.post_vendor_bill(p_bill_id uuid)
returns acct.journal_entries
language plpgsql
security definer
set search_path = acct, procurement, core, public
as $$
declare
  b procurement.vendor_bills;
  e acct.journal_entries;
  line procurement.vendor_bill_lines;
  expense_account uuid;
  vat_account uuid;
  payable_account uuid;
  period uuid;
  line_no integer := 0;
  net numeric(14,2);
  vat numeric(14,2);
begin
  if auth.uid() is null then raise exception 'Sign-in is required.' using errcode = '42501'; end if;
  if not core.has_permission('finance.post') then raise exception 'You do not have permission to post vendor bills.' using errcode = '42501'; end if;
  select * into b from procurement.vendor_bills where id = p_bill_id for update;
  if not found then raise exception 'Vendor bill not found.' using errcode = 'P0002'; end if;
  if b.status <> 'approved' then raise exception 'Only an approved vendor bill can be posted.' using errcode = '22023'; end if;
  if b.posted_journal_id is not null or exists (select 1 from acct.journal_entries where source_schema = 'procurement' and source_table = 'vendor_bills' and source_id = b.id::text and status <> 'void') then
    raise exception 'This vendor bill has already been posted.' using errcode = '23505';
  end if;
  if not acct.is_period_open(b.invoice_date) then raise exception 'The vendor bill date is outside an open fiscal period.' using errcode = '22023'; end if;
  select id into payable_account from acct.accounts where code = 'ERP-210000' and active;
  select id into vat_account from acct.accounts where code = 'ERP-117000' and active;
  select id into expense_account from acct.accounts where code = 'ERP-610000' and active;
  if payable_account is null or vat_account is null or expense_account is null then raise exception 'ERP payable accounts are not configured.' using errcode = '22023'; end if;
  select id into period from acct.fiscal_periods where company_id = 1 and b.invoice_date between period_start and period_end and status = 'open' limit 1;
  if period is null then raise exception 'No open fiscal period covers this vendor bill.' using errcode = '22023'; end if;
  insert into acct.journal_entries(entry_no, entry_date, branch_id, period_id, description, source_schema, source_table, source_id, status, created_by)
  values (acct.next_entry_no(b.invoice_date), b.invoice_date, b.branch_id, period, 'Vendor bill ' || b.invoice_no, 'procurement', 'vendor_bills', b.id::text, 'draft', auth.uid()) returning * into e;
  for line in select * from procurement.vendor_bill_lines where vendor_bill_id = b.id order by line_no loop
    if line.account_id is not null and not exists (select 1 from acct.accounts a where a.id = line.account_id and a.active and a.account_type in ('expense','asset')) then
      raise exception 'A vendor-bill line has an inactive or non-cost account.' using errcode = '22023';
    end if;
    line_no := line_no + 1;
    insert into acct.journal_lines(journal_entry_id, line_no, account_id, branch_id, memo, debit, credit)
    values (e.id, line_no, coalesce(line.account_id, expense_account), b.branch_id, line.item_label, line.net_amount, 0);
  end loop;
  if line_no = 0 then raise exception 'Vendor bill has no lines.' using errcode = '22023'; end if;
  select coalesce(sum(vat_amount), 0) into vat from procurement.vendor_bill_lines where vendor_bill_id = b.id;
  if vat > 0 then
    line_no := line_no + 1;
    insert into acct.journal_lines(journal_entry_id, line_no, account_id, branch_id, memo, debit, credit)
    values (e.id, line_no, vat_account, b.branch_id, 'Input VAT on ' || b.invoice_no, vat, 0);
  end if;
  select coalesce(sum(net_amount), 0), coalesce(sum(vat_amount), 0) into net, vat from procurement.vendor_bill_lines where vendor_bill_id = b.id;
  line_no := line_no + 1;
  insert into acct.journal_lines(journal_entry_id, line_no, account_id, branch_id, memo, debit, credit)
  values (e.id, line_no, payable_account, b.branch_id, 'Payable to vendor ' || b.invoice_no, 0, round(net + vat, 2));
  e := acct.post_journal(e.id);
  update procurement.vendor_bills set status = 'posted', posted_journal_id = e.id, posted_at = clock_timestamp(), posted_by = auth.uid(), updated_at = clock_timestamp() where id = b.id;
  insert into core.audit_log(actor_user_id, action, entity_schema, entity_table, entity_id, after_data, metadata)
  values (auth.uid(), 'POST', 'procurement', 'vendor_bills', b.id::text, to_jsonb(e), jsonb_build_object('journal_id', e.id, 'invoice_no', b.invoice_no));
  return e;
end;
$$;

grant execute on function acct.post_vendor_bill(uuid) to authenticated;

commit;
