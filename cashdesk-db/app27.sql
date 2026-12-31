-- WOFL ERP journal posting workflow.
-- Adds a controlled API for balanced journals without rewriting legacy cd_* data.

begin;

alter table acct.journal_entries
  add column if not exists voided_at timestamptz,
  add column if not exists voided_by uuid references auth.users(id) on delete set null,
  add column if not exists void_reason text;

create or replace function acct.assert_balanced(p_entry_id uuid)
returns void
language plpgsql
security definer
set search_path = acct, core, public
as $$
declare
  d numeric(14,2);
  c numeric(14,2);
  n integer;
begin
  select coalesce(sum(debit), 0), coalesce(sum(credit), 0), count(*)
    into d, c, n
  from acct.journal_lines
  where journal_entry_id = p_entry_id;
  if n < 2 or abs(d - c) > 0.005 or d <= 0 then
    raise exception 'Journal must have at least two lines and equal debit and credit totals.' using errcode = '22023';
  end if;
end;
$$;

create or replace function acct.next_entry_no(p_entry_date date)
returns text
language plpgsql
security definer
set search_path = acct, core, public
as $$
declare n bigint;
begin
  -- document_sequences predates company-wide (branch-neutral) journals and
  -- has a non-null branch key, so use a transaction advisory lock for the
  -- single company-wide journal sequence instead of inventing a fake branch.
  perform pg_advisory_xact_lock(hashtext('wofl-erp-journal-sequence'));
  select coalesce(max(nullif(regexp_replace(entry_no, '^.*-', ''), '')::bigint), 0) + 1
    into n from acct.journal_entries;
  return 'JRN-' || to_char(p_entry_date, 'YYYY') || '-' || lpad(n::text, 6, '0');
end;
$$;

create or replace function acct.post_journal(p_entry_id uuid)
returns acct.journal_entries
language plpgsql
security definer
set search_path = acct, core, public
as $$
declare e acct.journal_entries;
begin
  if not core.has_permission('finance.post') then
    raise exception 'You do not have permission to post journals.' using errcode = '42501';
  end if;
  select * into e from acct.journal_entries where id = p_entry_id for update;
  if not found then raise exception 'Journal not found.' using errcode = 'P0002'; end if;
  if e.status <> 'draft' then raise exception 'Only draft journals can be posted.' using errcode = '22023'; end if;
  if not acct.is_period_open(e.entry_date) then raise exception 'The journal date is outside an open fiscal period.' using errcode = '22023'; end if;
  perform acct.assert_balanced(e.id);
  update acct.journal_entries
     set status = 'posted', posted_at = clock_timestamp(), posted_by = auth.uid(), updated_at = clock_timestamp()
   where id = e.id
   returning * into e;
  insert into core.audit_log(actor_user_id, action, entity_schema, entity_table, entity_id, after_data)
  values (auth.uid(), 'POST', 'acct', 'journal_entries', e.id::text, to_jsonb(e));
  return e;
end;
$$;

create or replace function acct.void_journal(p_entry_id uuid, p_reason text)
returns acct.journal_entries
language plpgsql
security definer
set search_path = acct, core, public
as $$
declare e acct.journal_entries;
begin
  if not core.has_permission('finance.post') then
    raise exception 'You do not have permission to void journals.' using errcode = '42501';
  end if;
  select * into e from acct.journal_entries where id = p_entry_id for update;
  if not found then raise exception 'Journal not found.' using errcode = 'P0002'; end if;
  if e.status <> 'posted' then raise exception 'Only posted journals can be voided.' using errcode = '22023'; end if;
  update acct.journal_entries
     set status = 'void', voided_at = clock_timestamp(), voided_by = auth.uid(), void_reason = nullif(btrim(p_reason), ''), updated_at = clock_timestamp()
   where id = e.id
   returning * into e;
  insert into core.audit_log(actor_user_id, action, entity_schema, entity_table, entity_id, after_data, metadata)
  values (auth.uid(), 'VOID', 'acct', 'journal_entries', e.id::text, to_jsonb(e), jsonb_build_object('reason', e.void_reason));
  return e;
end;
$$;

create or replace function acct.create_simple_journal(
  p_entry_date date,
  p_description text,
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
declare e acct.journal_entries;
begin
  if not core.has_permission('finance.post') then
    raise exception 'You do not have permission to create journals.' using errcode = '42501';
  end if;
  if p_entry_date is null or nullif(btrim(p_description), '') is null or p_amount is null or p_amount <= 0 then
    raise exception 'Date, description and a positive amount are required.' using errcode = '22023';
  end if;
  if p_debit_account = p_credit_account then raise exception 'Debit and credit accounts must be different.' using errcode = '22023'; end if;
  if not exists (select 1 from acct.accounts where id = p_debit_account and active)
     or not exists (select 1 from acct.accounts where id = p_credit_account and active) then
    raise exception 'Both accounts must be active chart-of-account records.' using errcode = '22023';
  end if;
  if not acct.is_period_open(p_entry_date) then raise exception 'The journal date is outside an open fiscal period.' using errcode = '22023'; end if;
  insert into acct.journal_entries(entry_no, entry_date, branch_id, period_id, description, source_schema, source_table, status, created_by)
  select acct.next_entry_no(p_entry_date), p_entry_date, p_branch_id, id, btrim(p_description), 'acct', 'manual', 'draft', auth.uid()
  from acct.fiscal_periods where company_id = 1 and p_entry_date between period_start and period_end and status = 'open' limit 1
  returning * into e;
  if e.id is null then raise exception 'No open fiscal period covers this journal date.' using errcode = '22023'; end if;
  insert into acct.journal_lines(journal_entry_id, line_no, account_id, branch_id, memo, debit, credit)
  values (e.id, 1, p_debit_account, p_branch_id, coalesce(p_memo, ''), round(p_amount, 2), 0),
         (e.id, 2, p_credit_account, p_branch_id, coalesce(p_memo, ''), 0, round(p_amount, 2));
  if p_post then return acct.post_journal(e.id); end if;
  return e;
end;
$$;

-- Posted lines are immutable through the client. Drafts can be edited or deleted;
-- posting and voiding must go through the functions above.
drop policy if exists journals_manage on acct.journal_entries;
drop policy if exists journals_insert on acct.journal_entries;
drop policy if exists journals_update on acct.journal_entries;
drop policy if exists journals_delete on acct.journal_entries;
create policy journals_insert on acct.journal_entries for insert to authenticated
  with check (status = 'draft' and core.has_permission('finance.post'));
create policy journals_update on acct.journal_entries for update to authenticated
  using (status = 'draft' and core.has_permission('finance.post'))
  with check (status = 'draft' and core.has_permission('finance.post'));
create policy journals_delete on acct.journal_entries for delete to authenticated
  using (status = 'draft' and core.has_permission('finance.post'));

drop policy if exists journal_lines_manage on acct.journal_lines;
drop policy if exists journal_lines_insert on acct.journal_lines;
drop policy if exists journal_lines_update on acct.journal_lines;
drop policy if exists journal_lines_delete on acct.journal_lines;
create policy journal_lines_insert on acct.journal_lines for insert to authenticated
  with check (core.has_permission('finance.post') and exists (select 1 from acct.journal_entries e where e.id = journal_entry_id and e.status = 'draft'));
create policy journal_lines_update on acct.journal_lines for update to authenticated
  using (core.has_permission('finance.post') and exists (select 1 from acct.journal_entries e where e.id = journal_entry_id and e.status = 'draft'))
  with check (core.has_permission('finance.post') and exists (select 1 from acct.journal_entries e where e.id = journal_entry_id and e.status = 'draft'));
create policy journal_lines_delete on acct.journal_lines for delete to authenticated
  using (core.has_permission('finance.post') and exists (select 1 from acct.journal_entries e where e.id = journal_entry_id and e.status = 'draft'));

create or replace view acct.trial_balance
with (security_invoker = true)
as
select a.id as account_id, a.code, a.name, a.account_type, a.normal_balance,
       coalesce(sum(case when e.status = 'posted' then l.debit else 0 end), 0)::numeric(14,2) as debits,
       coalesce(sum(case when e.status = 'posted' then l.credit else 0 end), 0)::numeric(14,2) as credits,
       coalesce(sum(case when e.status = 'posted' then l.debit - l.credit else 0 end), 0)::numeric(14,2) as balance
from acct.accounts a
left join acct.journal_lines l on l.account_id = a.id
left join acct.journal_entries e on e.id = l.journal_entry_id
group by a.id, a.code, a.name, a.account_type, a.normal_balance;

grant execute on function acct.post_journal(uuid), acct.void_journal(uuid, text), acct.create_simple_journal(date, text, uuid, uuid, numeric, uuid, text, boolean) to authenticated;
grant select on acct.trial_balance to authenticated;
revoke all on function acct.assert_balanced(uuid), acct.next_entry_no(date) from public, anon, authenticated;

commit;
