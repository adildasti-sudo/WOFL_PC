-- WOFL ERP double-entry ledger foundation (Finance Desk project)
-- Additive only. Existing cd_* balances remain readable while posting is migrated.

begin;

create schema if not exists acct;

create table if not exists acct.accounts (
  id uuid primary key default gen_random_uuid(),
  company_id smallint not null default 1 references core.company(id),
  code text not null unique,
  name text not null,
  account_type text not null check (account_type in ('asset','liability','equity','revenue','expense','control')),
  normal_balance text not null check (normal_balance in ('debit','credit')),
  parent_id uuid references acct.accounts(id) on delete restrict,
  source_category text,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (company_id, name)
);
create index if not exists acct_accounts_type_idx on acct.accounts(account_type, active);

-- Preserve the current Cash Desk chart as a migration map. The account type can
-- be corrected in the Accounting screen before any ledger posting is enabled.
insert into acct.accounts(code, name, account_type, normal_balance, source_category)
select 'LEG-' || upper(substr(md5(lower(btrim(x.name))), 1, 10)), btrim(x.name), 'expense', 'debit', btrim(x.name)
from public.cd_setup s
cross join lateral jsonb_array_elements_text(case when jsonb_typeof(s.value) = 'array' then s.value else '[]'::jsonb end) x(name)
where s.key = 'categories' and btrim(x.name) <> ''
-- Category labels can differ only by case/spacing in the legacy setup. The
-- deterministic code is the migration key, so duplicate labels must not abort
-- the whole foundation transaction.
on conflict (code) do nothing;

create table if not exists acct.fiscal_periods (
  id uuid primary key default gen_random_uuid(),
  company_id smallint not null default 1 references core.company(id),
  period_start date not null,
  period_end date not null,
  status text not null default 'open' check (status in ('open','locked','closed')),
  locked_at timestamptz,
  locked_by uuid references auth.users(id) on delete set null,
  unique (company_id, period_start),
  check (period_end >= period_start)
);
insert into acct.fiscal_periods(company_id, period_start, period_end)
select 1,
       make_date(extract(year from c.financial_year_start)::int, 1, 1),
       make_date(extract(year from c.financial_year_start)::int, 12, 31)
from core.company c
where c.id = 1
on conflict (company_id, period_start) do nothing;

create table if not exists acct.journal_entries (
  id uuid primary key default gen_random_uuid(),
  entry_no text not null unique,
  entry_date date not null,
  branch_id uuid references core.branches(id) on delete restrict,
  period_id uuid references acct.fiscal_periods(id) on delete restrict,
  description text not null,
  source_schema text,
  source_table text,
  source_id text,
  status text not null default 'draft' check (status in ('draft','posted','void')),
  posted_at timestamptz,
  posted_by uuid references auth.users(id) on delete set null,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists acct_journal_entries_date_idx on acct.journal_entries(entry_date desc, branch_id);
create index if not exists acct_journal_entries_source_idx on acct.journal_entries(source_schema, source_table, source_id);

create table if not exists acct.journal_lines (
  id uuid primary key default gen_random_uuid(),
  journal_entry_id uuid not null references acct.journal_entries(id) on delete cascade,
  line_no integer not null check (line_no > 0),
  account_id uuid not null references acct.accounts(id) on delete restrict,
  branch_id uuid references core.branches(id) on delete restrict,
  memo text not null default '',
  debit numeric(14,2) not null default 0 check (debit >= 0),
  credit numeric(14,2) not null default 0 check (credit >= 0),
  check ((debit > 0 and credit = 0) or (credit > 0 and debit = 0)),
  unique (journal_entry_id, line_no)
);
create index if not exists acct_journal_lines_account_idx on acct.journal_lines(account_id, branch_id);

create table if not exists acct.posting_rules (
  id uuid primary key default gen_random_uuid(),
  document_type text not null,
  rule_name text not null,
  debit_account_id uuid not null references acct.accounts(id) on delete restrict,
  credit_account_id uuid not null references acct.accounts(id) on delete restrict,
  branch_id uuid references core.branches(id) on delete restrict,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (document_type, rule_name, branch_id)
);

create or replace function acct.is_period_open(p_date date)
returns boolean language sql stable security invoker set search_path = acct, core, public as $$
  select exists (
    select 1 from acct.fiscal_periods p
    where p.company_id = 1 and p_date between p.period_start and p.period_end and p.status = 'open'
  )
$$;

create or replace function acct.touch_updated_at()
returns trigger language plpgsql as $$
begin new.updated_at = clock_timestamp(); return new; end;
$$;
revoke all on function acct.touch_updated_at() from public, anon, authenticated;
drop trigger if exists touch_accounts on acct.accounts;
create trigger touch_accounts before update on acct.accounts for each row execute function acct.touch_updated_at();
drop trigger if exists touch_journal_entries on acct.journal_entries;
create trigger touch_journal_entries before update on acct.journal_entries for each row execute function acct.touch_updated_at();

do $$ declare t text;
begin
  foreach t in array array['accounts','fiscal_periods','journal_entries','journal_lines','posting_rules'] loop
    execute format('alter table acct.%I enable row level security', t);
  end loop;
end $$;
grant usage on schema acct to authenticated;
grant select, insert, update on acct.accounts, acct.fiscal_periods, acct.journal_entries, acct.journal_lines, acct.posting_rules to authenticated;

drop policy if exists accounts_read on acct.accounts;
create policy accounts_read on acct.accounts for select to authenticated using (core.has_permission('finance.view'));
drop policy if exists accounts_manage on acct.accounts;
create policy accounts_manage on acct.accounts for all to authenticated using (core.has_permission('finance.post')) with check (core.has_permission('finance.post'));
drop policy if exists periods_read on acct.fiscal_periods;
create policy periods_read on acct.fiscal_periods for select to authenticated using (core.has_permission('finance.view'));
drop policy if exists periods_manage on acct.fiscal_periods;
create policy periods_manage on acct.fiscal_periods for update to authenticated using (core.has_permission('finance.close_period')) with check (core.has_permission('finance.close_period'));
drop policy if exists journals_read on acct.journal_entries;
create policy journals_read on acct.journal_entries for select to authenticated using (core.has_permission('finance.view'));
drop policy if exists journals_manage on acct.journal_entries;
create policy journals_manage on acct.journal_entries for all to authenticated using (core.has_permission('finance.post')) with check (core.has_permission('finance.post'));
drop policy if exists journal_lines_read on acct.journal_lines;
create policy journal_lines_read on acct.journal_lines for select to authenticated using (core.has_permission('finance.view'));
drop policy if exists journal_lines_manage on acct.journal_lines;
create policy journal_lines_manage on acct.journal_lines for all to authenticated using (core.has_permission('finance.post')) with check (core.has_permission('finance.post'));
drop policy if exists posting_rules_read on acct.posting_rules;
create policy posting_rules_read on acct.posting_rules for select to authenticated using (core.has_permission('finance.view'));
drop policy if exists posting_rules_manage on acct.posting_rules;
create policy posting_rules_manage on acct.posting_rules for all to authenticated using (core.has_permission('finance.post')) with check (core.has_permission('finance.post'));

commit;
