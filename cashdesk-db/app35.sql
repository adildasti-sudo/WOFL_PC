-- WOFL ERP vendor-payment ledger posting.
-- Turns an approved allocation into one balanced, traceable AP payment journal.

begin;

insert into acct.accounts(code, name, account_type, normal_balance, source_category)
values
  ('ERP-102000', 'Bank Payment Clearing', 'asset', 'debit', 'ERP:bank_payment_clearing'),
  ('ERP-103000', 'Cheque Payment Clearing', 'asset', 'debit', 'ERP:cheque_payment_clearing')
on conflict (code) do update set name = excluded.name, account_type = excluded.account_type,
  normal_balance = excluded.normal_balance, source_category = excluded.source_category, active = true;

alter table fin.bill_payment_allocations
  add column if not exists posted_journal_id uuid references acct.journal_entries(id) on delete set null,
  add column if not exists posted_at timestamptz,
  add column if not exists posted_by uuid references auth.users(id) on delete set null;

create unique index if not exists fin_bill_payment_posting_unique
  on acct.journal_entries(source_schema, source_table, source_id)
  where source_schema = 'fin' and source_table = 'bill_payment_allocations' and status <> 'void';

create or replace function acct.post_bill_payment(p_allocation_id uuid)
returns acct.journal_entries
language plpgsql
security definer
set search_path = acct, fin, procurement, core, public
as $$
declare
  a fin.bill_payment_allocations;
  b procurement.vendor_bills;
  e acct.journal_entries;
  payable_account uuid;
  source_account uuid;
  period uuid;
  source_label text;
begin
  if auth.uid() is null then raise exception 'Sign-in is required.' using errcode = '42501'; end if;
  if not core.has_permission('finance.post') then raise exception 'You do not have permission to post vendor payments.' using errcode = '42501'; end if;
  select * into a from fin.bill_payment_allocations where id = p_allocation_id for update;
  if not found then raise exception 'Payment allocation not found.' using errcode = 'P0002'; end if;
  if a.status <> 'allocated' then raise exception 'Only an active payment allocation can be posted.' using errcode = '22023'; end if;
  if a.posted_journal_id is not null or exists (
    select 1 from acct.journal_entries where source_schema = 'fin' and source_table = 'bill_payment_allocations'
      and source_id = a.id::text and status <> 'void'
  ) then raise exception 'This payment allocation has already been posted.' using errcode = '23505'; end if;
  select * into b from procurement.vendor_bills where id = a.vendor_bill_id;
  if not found then raise exception 'Vendor bill not found.' using errcode = 'P0002'; end if;
  if b.status <> 'posted' then raise exception 'The vendor bill must be posted before its payment.' using errcode = '22023'; end if;
  if not acct.is_period_open(a.paid_on) then raise exception 'The payment date is outside an open fiscal period.' using errcode = '22023'; end if;
  select id into payable_account from acct.accounts where code = 'ERP-210000' and active;
  if payable_account is null then raise exception 'Trade Payables account is not configured.' using errcode = '22023'; end if;
  if a.bank_id is not null then
    select coalesce(nullif(btrim(account), ''), 'Bank transaction') into source_label from public.cd_bank where id = a.bank_id;
    if source_label is null then raise exception 'Bank transaction not found.' using errcode = 'P0002'; end if;
    select id into source_account from acct.accounts where code = 'ERP-102000' and active;
  else
    select coalesce('Cheque ' || coalesce(nullif(btrim(cheque_no), ''), p_allocation_id::text), 'Cheque payment') into source_label
      from public.cd_cheques where id = a.cheque_id and status not in ('Returned', 'Cancelled');
    if source_label is null then raise exception 'Cheque not found or it is returned/cancelled.' using errcode = 'P0002'; end if;
    select id into source_account from acct.accounts where code = 'ERP-103000' and active;
  end if;
  if source_account is null then raise exception 'Payment clearing accounts are not configured.' using errcode = '22023'; end if;
  select id into period from acct.fiscal_periods where company_id = 1 and a.paid_on between period_start and period_end and status = 'open' limit 1;
  if period is null then raise exception 'No open fiscal period covers this payment.' using errcode = '22023'; end if;

  insert into acct.journal_entries(entry_no, entry_date, branch_id, period_id, description, source_schema, source_table, source_id, status, created_by)
  values (acct.next_entry_no(a.paid_on), a.paid_on, b.branch_id, period,
          'Vendor payment · ' || b.invoice_no || ' · ' || source_label,
          'fin', 'bill_payment_allocations', a.id::text, 'draft', auth.uid()) returning * into e;
  insert into acct.journal_lines(journal_entry_id, line_no, account_id, branch_id, memo, debit, credit)
  values (e.id, 1, payable_account, b.branch_id, 'Settle vendor bill ' || b.invoice_no, round(a.amount, 2), 0),
         (e.id, 2, source_account, b.branch_id, source_label, 0, round(a.amount, 2));
  e := acct.post_journal(e.id);
  update fin.bill_payment_allocations
    set posted_journal_id = e.id, posted_at = clock_timestamp(), posted_by = auth.uid(), updated_at = clock_timestamp()
    where id = a.id;
  insert into core.audit_log(actor_user_id, action, entity_schema, entity_table, entity_id, after_data, metadata)
  values (auth.uid(), 'POST', 'fin', 'bill_payment_allocations', a.id::text, to_jsonb(e),
          jsonb_build_object('journal_id', e.id, 'invoice_no', b.invoice_no, 'amount', a.amount));
  return e;
end;
$$;

create or replace function fin.void_bill_payment(p_allocation_id uuid, p_reason text)
returns fin.bill_payment_allocations
language plpgsql
security definer
set search_path = fin, acct, procurement, core, public
as $$
declare a fin.bill_payment_allocations;
begin
  if auth.uid() is null then raise exception 'Sign-in is required.' using errcode = '42501'; end if;
  if not core.has_permission('finance.post') then raise exception 'You do not have permission to void payment allocations.' using errcode = '42501'; end if;
  if nullif(btrim(p_reason), '') is null then raise exception 'Enter a reason for voiding this allocation.' using errcode = '22023'; end if;
  select * into a from fin.bill_payment_allocations where id = p_allocation_id for update;
  if not found then raise exception 'Payment allocation not found.' using errcode = 'P0002'; end if;
  if a.status <> 'allocated' then raise exception 'Only an active allocation can be voided.' using errcode = '22023'; end if;
  if a.posted_journal_id is not null then perform acct.void_journal(a.posted_journal_id, btrim(p_reason)); end if;
  update fin.bill_payment_allocations
    set status = 'void', voided_at = clock_timestamp(), voided_by = auth.uid(), void_reason = btrim(p_reason), updated_at = clock_timestamp()
    where id = a.id returning * into a;
  insert into core.audit_log(actor_user_id, action, entity_schema, entity_table, entity_id, after_data, metadata)
  values (auth.uid(), 'VOID', 'fin', 'bill_payment_allocations', a.id::text, to_jsonb(a),
          jsonb_build_object('reason', a.void_reason, 'journal_id', a.posted_journal_id));
  return a;
end;
$$;

grant execute on function acct.post_bill_payment(uuid), fin.void_bill_payment(uuid, text) to authenticated;
grant select on fin.bill_payment_allocations to authenticated;

commit;
