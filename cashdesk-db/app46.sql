-- WOFL ERP payroll payment linking.
-- Links a Cash Desk bank outflow or cheque to a posted payroll accrual and
-- posts the balanced payable-to-clearing journal without copying the source.

begin;

create table if not exists acct.payroll_payment_links(
  id uuid primary key default gen_random_uuid(),
  accrual_journal_id uuid not null references acct.journal_entries(id) on delete restrict,
  payment_journal_id uuid references acct.journal_entries(id) on delete set null,
  bank_id bigint references public.cd_bank(id) on delete restrict,
  cheque_id bigint references public.cd_cheques(id) on delete restrict,
  payable_account_id uuid not null references acct.accounts(id) on delete restrict,
  paid_on date not null,
  amount numeric(14,2) not null check(amount > 0),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  check (num_nonnulls(bank_id, cheque_id) = 1),
  unique(bank_id), unique(cheque_id)
);
alter table acct.payroll_payment_links enable row level security;
grant usage on schema acct to authenticated;
grant select, insert, update on acct.payroll_payment_links to authenticated;
drop policy if exists payroll_payment_links_read on acct.payroll_payment_links;
create policy payroll_payment_links_read on acct.payroll_payment_links for select to authenticated
  using (core.has_permission('finance.view'));
drop policy if exists payroll_payment_links_manage on acct.payroll_payment_links;
create policy payroll_payment_links_manage on acct.payroll_payment_links for all to authenticated
  using (core.has_permission('finance.post')) with check (core.has_permission('finance.post'));

create unique index if not exists acct_payroll_payment_source_unique
  on acct.journal_entries(source_schema, source_table, source_id)
  where source_schema = 'payroll' and source_table in ('bank_payment','cheque_payment') and status <> 'void';

create or replace function acct.post_payroll_payment(
  p_accrual_journal_id uuid,
  p_bank_id bigint default null,
  p_cheque_id bigint default null,
  p_amount numeric default null,
  p_payable_account_id uuid default null
) returns acct.journal_entries
language plpgsql security definer
set search_path = acct, core, public
as $$
declare
  accrual acct.journal_entries;
  payment acct.journal_entries;
  link acct.payroll_payment_links;
  source_amount numeric(14,2);
  amount numeric(14,2);
  paid_on date;
  payable uuid := p_payable_account_id;
  clearing uuid;
  v_source_table text;
  v_source_id text;
  source_label text;
  payable_count int;
begin
  if auth.uid() is null then raise exception 'Sign-in is required.' using errcode = '42501'; end if;
  if not core.has_permission('finance.post') then raise exception 'You do not have permission to post payroll payments.' using errcode = '42501'; end if;
  if num_nonnulls(p_bank_id, p_cheque_id) <> 1 then raise exception 'Choose exactly one bank outflow or cheque.' using errcode = '22023'; end if;
  select * into accrual from acct.journal_entries where id = p_accrual_journal_id for update;
  if not found or accrual.source_schema <> 'payroll' or accrual.source_table <> 'payslips' then
    raise exception 'Choose a payroll accrual journal.' using errcode = '22023';
  end if;
  if accrual.status <> 'posted' then raise exception 'Post the payroll accrual before linking its payment.' using errcode = '22023'; end if;

  if p_bank_id is not null then
    select day, coalesce(money_out, 0), coalesce(nullif(btrim(payee), ''), 'Payroll bank payment')
      into paid_on, source_amount, source_label from public.cd_bank where id = p_bank_id;
    v_source_table := 'bank_payment'; v_source_id := p_bank_id::text;
    select id into clearing from acct.accounts where code = 'ERP-102000' and active;
  else
    select coalesce(revised, day), amount, coalesce(nullif(btrim(payee), ''), 'Payroll cheque payment')
      into paid_on, source_amount, source_label from public.cd_cheques where id = p_cheque_id and status not in ('Returned','Cancelled');
    v_source_table := 'cheque_payment'; v_source_id := p_cheque_id::text;
    select id into clearing from acct.accounts where code = 'ERP-103000' and active;
  end if;
  if paid_on is null then raise exception 'Payment source not found or it has no valid date.' using errcode = 'P0002'; end if;
  if source_amount <= 0 then raise exception 'Choose a payment source with a positive amount.' using errcode = '22023'; end if;
  amount := round(coalesce(p_amount, source_amount), 2);
  if amount <= 0 or amount > source_amount + 0.005 then raise exception 'Payroll payment exceeds the source amount.' using errcode = '22023'; end if;
  if clearing is null then raise exception 'Payroll payment clearing account is not configured.' using errcode = '22023'; end if;
  if exists (select 1 from acct.journal_entries je where je.source_schema = 'payroll' and je.source_table = v_source_table and je.source_id = v_source_id and je.status <> 'void') then
    raise exception 'This payment source is already linked to payroll.' using errcode = '23505';
  end if;
  if exists (select 1 from acct.payroll_payment_links where (p_bank_id is not null and bank_id = p_bank_id) or (p_cheque_id is not null and cheque_id = p_cheque_id)) then
    raise exception 'This payment source is already linked to payroll.' using errcode = '23505';
  end if;

  if payable is null then
    select count(*) into payable_count from acct.journal_lines
      where journal_entry_id = accrual.id and credit > 0 and account_id in (select id from acct.accounts where account_type in ('liability','control'));
    if payable_count <> 1 then raise exception 'Choose the salary or deductions payable account to settle.' using errcode = '22023'; end if;
    select account_id into payable from acct.journal_lines
      where journal_entry_id = accrual.id and credit > 0 and account_id in (select id from acct.accounts where account_type in ('liability','control')) limit 1;
  end if;
  if not exists (select 1 from acct.journal_lines l join acct.accounts a on a.id = l.account_id where l.journal_entry_id = accrual.id and l.account_id = payable and l.credit > 0 and a.account_type in ('liability','control')) then
    raise exception 'The selected account is not a payable line on the payroll accrual.' using errcode = '22023';
  end if;
  if not acct.is_period_open(paid_on) then raise exception 'The payment date is outside an open fiscal period.' using errcode = '22023'; end if;

  insert into acct.journal_entries(entry_no, entry_date, branch_id, period_id, description, source_schema, source_table, source_id, status, created_by)
  select acct.next_entry_no(paid_on), paid_on, accrual.branch_id, id,
    left('Payroll payment · ' || source_label, 240), 'payroll', v_source_table, v_source_id, 'draft', auth.uid()
  from acct.fiscal_periods where company_id = 1 and paid_on between period_start and period_end and status = 'open' limit 1
  returning * into payment;
  if payment.id is null then raise exception 'No open fiscal period covers this payment.' using errcode = '22023'; end if;
  insert into acct.journal_lines(journal_entry_id, line_no, account_id, branch_id, memo, debit, credit)
  values (payment.id, 1, payable, accrual.branch_id, 'Settle payroll payable', amount, 0),
         (payment.id, 2, clearing, accrual.branch_id, source_label, 0, amount);
  payment := acct.post_journal(payment.id);
  insert into acct.payroll_payment_links(accrual_journal_id, payment_journal_id, bank_id, cheque_id, payable_account_id, paid_on, amount, created_by)
  values (accrual.id, payment.id, p_bank_id, p_cheque_id, payable, paid_on, amount, auth.uid()) returning * into link;
  insert into core.audit_log(actor_user_id, action, entity_schema, entity_table, entity_id, after_data, metadata)
  values (auth.uid(), 'POST', 'acct', 'payroll_payment_links', link.id::text, to_jsonb(link), jsonb_build_object('accrual_journal_id', accrual.id, 'payment_journal_id', payment.id));
  return payment;
end;
$$;
grant execute on function acct.post_payroll_payment(uuid, bigint, bigint, numeric, uuid) to authenticated;

commit;
