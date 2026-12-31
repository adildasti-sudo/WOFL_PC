-- WOFL payroll-to-ledger handoff.
-- Creates a balanced, duplicate-safe draft accrual per payroll period and
-- branch. The user reviews and posts it from the Journal screen.

begin;

create or replace function acct.create_payroll_accrual(
  p_period date,
  p_branch_id uuid,
  p_expense_account uuid,
  p_payable_account uuid,
  p_deduction_account uuid,
  p_gross numeric,
  p_deductions numeric default 0,
  p_description text default 'Payroll accrual'
) returns acct.journal_entries
language plpgsql
security definer
set search_path = acct, core, public
as $$
declare
  e acct.journal_entries;
  v_gross numeric(14,2) := round(coalesce(p_gross, 0), 2);
  v_deductions numeric(14,2) := round(coalesce(p_deductions, 0), 2);
  v_net numeric(14,2);
  v_key text;
begin
  if not core.has_permission('finance.post') then
    raise exception 'You do not have permission to create payroll journals.' using errcode = '42501';
  end if;
  if p_period is null or p_period <> date_trunc('month', p_period)::date then
    raise exception 'Payroll period must be the first day of a month.' using errcode = '22023';
  end if;
  if v_gross <= 0 or v_deductions < 0 or v_deductions > v_gross then
    raise exception 'Payroll gross and deductions must be valid, and deductions cannot exceed gross.' using errcode = '22023';
  end if;
  if p_expense_account = p_payable_account or p_expense_account = p_deduction_account or p_payable_account = p_deduction_account then
    raise exception 'Payroll accounts must be different.' using errcode = '22023';
  end if;
  if not exists (select 1 from acct.accounts where id = p_expense_account and active and account_type = 'expense') then
    raise exception 'Choose an active expense account for payroll.' using errcode = '22023';
  end if;
  if not exists (select 1 from acct.accounts where id = p_payable_account and active and account_type in ('liability', 'control')) then
    raise exception 'Choose an active payable or control account for net salaries.' using errcode = '22023';
  end if;
  if v_deductions > 0 and not exists (select 1 from acct.accounts where id = p_deduction_account and active and account_type in ('liability', 'control')) then
    raise exception 'Choose an active payable or control account for deductions.' using errcode = '22023';
  end if;
  if not acct.is_period_open(p_period) then
    raise exception 'The payroll period is outside an open fiscal period.' using errcode = '22023';
  end if;
  v_key := to_char(p_period, 'YYYY-MM') || ':' || coalesce(p_branch_id::text, 'unassigned');
  if exists (select 1 from acct.journal_entries where source_schema = 'payroll' and source_table = 'payslips' and source_id = v_key and status <> 'void') then
    raise exception 'A payroll journal already exists for this period and branch.' using errcode = '23505';
  end if;
  v_net := v_gross - v_deductions;
  insert into acct.journal_entries(entry_no, entry_date, branch_id, period_id, description, source_schema, source_table, source_id, status, created_by)
  select acct.next_entry_no(p_period), p_period, p_branch_id, id, left(coalesce(nullif(btrim(p_description), ''), 'Payroll accrual'), 240), 'payroll', 'payslips', v_key, 'draft', auth.uid()
  from acct.fiscal_periods where company_id = 1 and p_period between period_start and period_end and status = 'open' limit 1
  returning * into e;
  if e.id is null then raise exception 'No open fiscal period covers this payroll period.' using errcode = '22023'; end if;
  insert into acct.journal_lines(journal_entry_id, line_no, account_id, branch_id, memo, debit, credit)
  values (e.id, 1, p_expense_account, p_branch_id, 'Gross payroll cost', v_gross, 0),
         (e.id, 2, p_payable_account, p_branch_id, 'Net salaries payable', 0, v_net);
  if v_deductions > 0 then
    insert into acct.journal_lines(journal_entry_id, line_no, account_id, branch_id, memo, debit, credit)
    values (e.id, 3, p_deduction_account, p_branch_id, 'Payroll deductions payable', 0, v_deductions);
  end if;
  insert into core.audit_log(actor_user_id, action, entity_schema, entity_table, entity_id, after_data, metadata)
  values (auth.uid(), 'CREATE_DRAFT', 'payroll', 'payslips', v_key, to_jsonb(e), jsonb_build_object('gross', v_gross, 'deductions', v_deductions, 'branch_id', p_branch_id));
  return e;
end;
$$;

grant execute on function acct.create_payroll_accrual(date, uuid, uuid, uuid, uuid, numeric, numeric, text) to authenticated;

commit;
