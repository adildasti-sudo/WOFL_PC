-- WOFL ERP tax-code master (Finance Desk project).
-- Additive and idempotent. Existing bill/sales rows keep their stored VAT rate;
-- this table provides explicit treatment and input/output account mapping for
-- new posting workflows and VAT working reports.

begin;

create table if not exists acct.tax_codes (
  id uuid primary key default gen_random_uuid(),
  company_id smallint not null default 1 references core.company(id),
  code text not null,
  name text not null,
  rate numeric(5,2) not null default 0 check (rate between 0 and 100),
  tax_type text not null default 'standard' check (tax_type in ('standard','zero_rated','exempt')),
  input_account_id uuid references acct.accounts(id) on delete restrict,
  output_account_id uuid references acct.accounts(id) on delete restrict,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (company_id, code),
  check (tax_type = 'standard' or rate = 0)
);

create index if not exists acct_tax_codes_active_idx on acct.tax_codes(company_id, active, code);

insert into acct.tax_codes(company_id, code, name, rate, tax_type, input_account_id, output_account_id)
select 1, 'VAT5', 'Standard VAT 5%', 5, 'standard',
       (select id from acct.accounts where company_id = 1 and lower(name) = 'input vat recoverable' limit 1),
       (select id from acct.accounts where company_id = 1 and lower(name) in ('output vat payable','vat payable') limit 1)
where not exists (select 1 from acct.tax_codes where company_id = 1 and code = 'VAT5');

insert into acct.tax_codes(company_id, code, name, rate, tax_type)
select 1, 'ZERO', 'Zero-rated', 0, 'zero_rated'
where not exists (select 1 from acct.tax_codes where company_id = 1 and code = 'ZERO');

insert into acct.tax_codes(company_id, code, name, rate, tax_type)
select 1, 'EXEMPT', 'Exempt', 0, 'exempt'
where not exists (select 1 from acct.tax_codes where company_id = 1 and code = 'EXEMPT');

create or replace function acct.touch_tax_code_updated_at()
returns trigger language plpgsql set search_path = acct as $$
begin new.updated_at = clock_timestamp(); return new; end;
$$;
drop trigger if exists touch_tax_codes on acct.tax_codes;
create trigger touch_tax_codes before update on acct.tax_codes for each row execute function acct.touch_tax_code_updated_at();

alter table acct.tax_codes enable row level security;
grant select, insert, update on acct.tax_codes to authenticated;
drop policy if exists tax_codes_read on acct.tax_codes;
create policy tax_codes_read on acct.tax_codes for select to authenticated
  using (core.has_permission('finance.view'));
drop policy if exists tax_codes_manage on acct.tax_codes;
create policy tax_codes_manage on acct.tax_codes for insert to authenticated
  with check (core.has_permission('finance.post'));
drop policy if exists tax_codes_update on acct.tax_codes;
create policy tax_codes_update on acct.tax_codes for update to authenticated
  using (core.has_permission('finance.post'))
  with check (core.has_permission('finance.post'));

revoke all on function acct.touch_tax_code_updated_at() from public, anon, authenticated;

commit;
