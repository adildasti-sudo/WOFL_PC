-- WOFL inter-account transfer posting.
-- A Cash Desk transfer must move value between bank/cash asset accounts,
-- never create an expense. This also repairs the historical Dec-2026 petty
-- cash funding journal reclassified by app53.sql.

begin;

create or replace function fin.auto_post_cashdesk_row()
returns trigger
language plpgsql
security definer
set search_path = fin, acct, core, public
as $$
declare
  source_name text := tg_table_name;
  v_source_id text := new.id::text;
  prior_schema text;
  e acct.journal_entries;
  branch uuid;
  period uuid;
  debit_account uuid;
  credit_account uuid;
  amount numeric(14,2);
  key text;
  transfer_name text;
  line_no integer := 2;
begin
  if to_regclass('acct.journal_entries') is null or to_regclass('fin.legacy_account_map') is null then
    return new;
  end if;
  if not (public.is_cashdesk_admin() or core.has_permission('finance.post')) then
    raise exception 'ERP posting requires Cash Desk administrator or finance.post permission.' using errcode = '42501';
  end if;
  select source_schema into prior_schema
    from acct.journal_entries
   where source_schema in ('cashdesk', 'legacy') and source_table = source_name and source_id = v_source_id and status <> 'void'
   order by created_at desc limit 1;
  if new.voided_at is not null then
    update acct.journal_entries
       set status = 'void', voided_at = clock_timestamp(), voided_by = auth.uid(),
           void_reason = coalesce(new.void_reason, 'Cash Desk source row voided'), updated_at = clock_timestamp()
     where source_schema in ('cashdesk', 'legacy') and source_table = source_name and source_id = v_source_id and status = 'posted';
    return new;
  end if;
  if prior_schema = 'legacy' then return new; end if;
  if prior_schema = 'cashdesk' and tg_op = 'UPDATE' then
    update acct.journal_entries
       set status = 'void', voided_at = clock_timestamp(), voided_by = auth.uid(),
           void_reason = 'Cash Desk source row edited', updated_at = clock_timestamp()
     where source_schema = 'cashdesk' and source_table = source_name and source_id = v_source_id and status = 'posted';
  elsif prior_schema = 'cashdesk' then return new; end if;

  if source_name = 'cd_sales' then
    amount := round((select coalesce(sum(value::numeric), 0) from jsonb_each_text(new.amounts)), 2);
    if amount <= 0 then return new; end if;
    branch := fin.legacy_branch(new.branch); period := fin.legacy_period(new.day);
    debit_account := fin.legacy_account('sales-clearing', 'all', 'asset', 'debit', 'Sales clearing');
    insert into acct.journal_entries(entry_no, entry_date, branch_id, period_id, description, source_schema, source_table, source_id, status, posted_at, posted_by, created_by)
    values (acct.next_entry_no(new.day), new.day, branch, period, 'Sales · ' || coalesce(new.branch, 'Company-wide'), 'cashdesk', source_name, v_source_id, 'posted', clock_timestamp(), auth.uid(), auth.uid())
    returning * into e;
    insert into acct.journal_lines(journal_entry_id, line_no, account_id, branch_id, memo, debit, credit)
    values (e.id, 1, debit_account, branch, 'Sales clearing', amount, 0);
    for key in select j.key from jsonb_each_text(new.amounts) as j(key, value) where j.value::numeric > 0 loop
      credit_account := fin.legacy_account('sales-revenue', key, 'revenue', 'credit', key || ' revenue');
      insert into acct.journal_lines(journal_entry_id, line_no, account_id, branch_id, memo, debit, credit)
      values (e.id, line_no, credit_account, branch, key, 0, round((new.amounts ->> key)::numeric, 2));
      line_no := line_no + 1;
    end loop;
  elsif source_name = 'cd_bank' then
    amount := round(coalesce(nullif(new.money_in, 0), new.money_out, 0), 2);
    if amount <= 0 then return new; end if;
    branch := fin.legacy_branch(new.site); period := fin.legacy_period(new.day);
    debit_account := fin.legacy_account('bank', coalesce(nullif(btrim(new.account), ''), 'Unassigned bank'), 'asset', 'debit', coalesce(nullif(btrim(new.account), ''), 'Unassigned bank'));
    if lower(coalesce(new.type, '')) = 'inter-account transfer' then
      transfer_name := coalesce(nullif(btrim(new.category), ''), nullif(btrim(new.payee), ''), 'Other');
      if transfer_name ~* 'petty cash|cash on hand' then transfer_name := 'Cash on Hand'; end if;
      if coalesce(new.money_out, 0) > 0 then
        credit_account := debit_account;
        debit_account := fin.legacy_account('bank', transfer_name, 'asset', 'debit', transfer_name);
      else
        credit_account := fin.legacy_account('bank', transfer_name, 'asset', 'debit', transfer_name);
      end if;
    elsif coalesce(new.money_in, 0) > 0 then
      if new.type = 'Cash deposit' then
        credit_account := fin.legacy_account('sales-clearing', 'all', 'asset', 'debit', 'Sales clearing');
      else
        credit_account := fin.legacy_account('income', coalesce(nullif(btrim(new.category), ''), 'Legacy income'), 'revenue', 'credit', coalesce(nullif(btrim(new.category), ''), 'Legacy income'));
      end if;
    else
      credit_account := debit_account;
      debit_account := fin.legacy_account('expense', coalesce(nullif(btrim(new.category), ''), 'Legacy expense'), 'expense', 'debit', coalesce(nullif(btrim(new.category), ''), 'Legacy expense'));
    end if;
    insert into acct.journal_entries(entry_no, entry_date, branch_id, period_id, description, source_schema, source_table, source_id, status, posted_at, posted_by, created_by)
    values (acct.next_entry_no(new.day), new.day, branch, period, 'Banking · ' || coalesce(new.payee, new.type, 'movement'), 'cashdesk', source_name, v_source_id, 'posted', clock_timestamp(), auth.uid(), auth.uid())
    returning * into e;
    insert into acct.journal_lines(journal_entry_id, line_no, account_id, branch_id, memo, debit, credit)
    values (e.id, 1, debit_account, branch, coalesce(new.payee, new.type, ''), case when new.money_out > 0 then amount else 0 end, case when new.money_in > 0 then amount else 0 end),
           (e.id, 2, credit_account, branch, coalesce(new.category, new.type, ''), case when new.money_in > 0 then amount else 0 end, case when new.money_out > 0 then amount else 0 end);
  end if;
  insert into core.audit_log(actor_user_id, action, entity_schema, entity_table, entity_id, after_data)
  values (auth.uid(), 'AUTO_POST', 'public', source_name, v_source_id, to_jsonb(new));
  return new;
end;
$$;

-- Reclassify the already-posted historical journal for the repaired transfer.
do $$
declare
  v_entry uuid;
  v_cash uuid;
  v_adcb uuid;
begin
  select id into v_entry
    from acct.journal_entries
   where source_table = 'cd_bank' and source_id = '558' and status = 'posted'
   order by created_at desc limit 1;
  select id into v_cash from acct.accounts where source_category = 'LEGACY:bank:Cash on Hand' and active limit 1;
  select id into v_adcb from acct.accounts where source_category = 'LEGACY:bank:ADCB' and active limit 1;
  if v_entry is not null and v_cash is not null and v_adcb is not null then
    update acct.journal_lines set account_id = v_cash, memo = 'Cash on Hand funding'
     where journal_entry_id = v_entry and debit = 7300 and credit = 0;
    update acct.journal_lines set account_id = v_adcb, memo = 'ADCB funding transfer'
     where journal_entry_id = v_entry and credit = 7300 and debit = 0;
    update acct.journal_entries set description = 'Inter-account transfer · ADCB → Cash on Hand', updated_at = clock_timestamp()
     where id = v_entry;
  end if;
end;
$$;

commit;
