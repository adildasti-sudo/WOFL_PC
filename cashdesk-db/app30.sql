-- WOFL ERP ledger controls: fiscal-period state machine and opening balances.
-- Additive and idempotent. Existing Cash Desk data is not rewritten.

begin;

create or replace function acct.set_period_status(
  p_period_id uuid,
  p_status text
)
returns acct.fiscal_periods
language plpgsql
security definer
set search_path = acct, core, public
as $$
declare
  p acct.fiscal_periods;
  old_status text;
  next_status text := lower(btrim(coalesce(p_status, '')));
  draft_count integer;
begin
  if not core.has_permission('finance.close_period') then
    raise exception 'You do not have permission to control fiscal periods.' using errcode = '42501';
  end if;
  if next_status not in ('open', 'locked', 'closed') then
    raise exception 'Period status must be open, locked or closed.' using errcode = '22023';
  end if;
  select * into p from acct.fiscal_periods where id = p_period_id for update;
  if not found then raise exception 'Fiscal period not found.' using errcode = 'P0002'; end if;
  if p.status = next_status then return p; end if;
  old_status := p.status;
  if next_status = 'closed' then
    select count(*) into draft_count
    from acct.journal_entries
    where period_id = p.id and status = 'draft';
    if draft_count > 0 then
      raise exception 'Close blocked: % draft journal(s) still need review.', draft_count using errcode = '22023';
    end if;
  end if;
  update acct.fiscal_periods
     set status = next_status,
         locked_at = case when next_status = 'open' then null else coalesce(locked_at, clock_timestamp()) end,
         locked_by = case when next_status = 'open' then null else coalesce(locked_by, auth.uid()) end
   where id = p.id
   returning * into p;
  insert into core.audit_log(actor_user_id, action, entity_schema, entity_table, entity_id, before_data, after_data, metadata)
  values (auth.uid(), 'PERIOD_STATUS', 'acct', 'fiscal_periods', p.id::text,
          jsonb_build_object('status', old_status),
          to_jsonb(p), jsonb_build_object('status', next_status));
  return p;
end;
$$;

create or replace function acct.create_opening_balance(
  p_entry_date date,
  p_debit_account uuid,
  p_credit_account uuid,
  p_amount numeric,
  p_branch_id uuid default null,
  p_memo text default '',
  p_post boolean default false
)
returns acct.journal_entries
language plpgsql
security definer
set search_path = acct, core, public
as $$
declare
  e acct.journal_entries;
  period_row acct.fiscal_periods;
  source_key text;
begin
  if not core.has_permission('finance.post') then
    raise exception 'You do not have permission to create opening balances.' using errcode = '42501';
  end if;
  if p_entry_date is null or p_amount is null or p_amount <= 0 then
    raise exception 'Opening balance date and a positive amount are required.' using errcode = '22023';
  end if;
  if p_debit_account = p_credit_account then
    raise exception 'Debit and credit accounts must be different.' using errcode = '22023';
  end if;
  if not exists (select 1 from acct.accounts where id = p_debit_account and active)
     or not exists (select 1 from acct.accounts where id = p_credit_account and active) then
    raise exception 'Both accounts must be active chart-of-account records.' using errcode = '22023';
  end if;
  select * into period_row
  from acct.fiscal_periods
  where company_id = 1 and p_entry_date between period_start and period_end and status = 'open'
  order by period_start desc limit 1;
  if not found then raise exception 'The opening balance date must be inside an open fiscal period.' using errcode = '22023'; end if;
  if p_entry_date <> period_row.period_start then
    raise exception 'Opening balances must use the first day of the selected fiscal period (%).', period_row.period_start using errcode = '22023';
  end if;
  insert into acct.journal_entries(entry_no, entry_date, branch_id, period_id, description, source_schema, source_table, status, created_by)
  values (acct.next_entry_no(p_entry_date), p_entry_date, p_branch_id, period_row.id,
          'Opening balance' || case when nullif(btrim(p_memo), '') is null then '' else ' · ' || btrim(p_memo) end,
          'acct', 'opening_balance', 'draft', auth.uid())
  returning * into e;
  source_key := 'ob:' || e.id::text;
  update acct.journal_entries set source_id = source_key where id = e.id returning * into e;
  insert into acct.journal_lines(journal_entry_id, line_no, account_id, branch_id, memo, debit, credit)
  values (e.id, 1, p_debit_account, p_branch_id, coalesce(btrim(p_memo), ''), round(p_amount, 2), 0),
         (e.id, 2, p_credit_account, p_branch_id, coalesce(btrim(p_memo), ''), 0, round(p_amount, 2));
  insert into core.audit_log(actor_user_id, action, entity_schema, entity_table, entity_id, after_data, metadata)
  values (auth.uid(), 'OPENING_BALANCE_CREATE', 'acct', 'journal_entries', e.id::text, to_jsonb(e),
          jsonb_build_object('amount', round(p_amount, 2), 'period_id', period_row.id));
  if p_post then return acct.post_journal(e.id); end if;
  return e;
end;
$$;

-- Period transitions must go through the audited RPC; callers can still read the register.
drop policy if exists periods_manage on acct.fiscal_periods;
revoke insert, update, delete on acct.fiscal_periods from authenticated;
grant select on acct.fiscal_periods to authenticated;

grant execute on function acct.set_period_status(uuid, text), acct.create_opening_balance(date, uuid, uuid, numeric, uuid, text, boolean) to authenticated;
revoke all on function acct.set_period_status(uuid, text), acct.create_opening_balance(date, uuid, uuid, numeric, uuid, text, boolean) from public, anon;

commit;
