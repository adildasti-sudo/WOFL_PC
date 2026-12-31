-- WOFL ERP fixed-asset register and straight-line schedule.
-- This is a controlled register only: it does not post depreciation journals.

begin;

create table if not exists acct.fixed_assets (
  id uuid primary key default gen_random_uuid(),
  company_id smallint not null default 1 references core.company(id),
  asset_no text not null,
  asset_name text not null,
  asset_account_id uuid not null references acct.accounts(id) on delete restrict,
  accumulated_account_id uuid not null references acct.accounts(id) on delete restrict,
  depreciation_expense_account_id uuid not null references acct.accounts(id) on delete restrict,
  branch_id uuid references core.branches(id) on delete restrict,
  acquired_on date not null,
  in_service_on date not null,
  cost numeric(14,2) not null check (cost > 0),
  residual_value numeric(14,2) not null default 0 check (residual_value >= 0),
  useful_life_months integer not null check (useful_life_months > 0),
  method text not null default 'straight_line' check (method = 'straight_line'),
  status text not null default 'draft' check (status in ('draft', 'active', 'disposed')),
  disposed_on date,
  notes text not null default '',
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (company_id, asset_no),
  check (residual_value <= cost),
  check (in_service_on >= acquired_on),
  check (status <> 'disposed' or disposed_on is not null)
);

create index if not exists fixed_assets_company_status_idx on acct.fixed_assets(company_id, status, asset_no);
create index if not exists fixed_assets_branch_idx on acct.fixed_assets(company_id, branch_id);

create or replace function acct.touch_fixed_asset_updated_at()
returns trigger language plpgsql set search_path = acct as $$
begin
  new.updated_at = clock_timestamp();
  return new;
end;
$$;

drop trigger if exists touch_fixed_assets on acct.fixed_assets;
create trigger touch_fixed_assets before update on acct.fixed_assets
for each row execute function acct.touch_fixed_asset_updated_at();

drop view if exists acct.fixed_asset_schedule;
create view acct.fixed_asset_schedule
with (security_invoker = true)
as
with base as (
  select f.*,
         greatest(0, least(
           f.useful_life_months,
           (date_part('year', age(current_date, f.in_service_on))::integer * 12)
             + date_part('month', age(current_date, f.in_service_on))::integer + 1
         )) as elapsed_months,
         (f.cost - f.residual_value) as depreciable_amount
  from acct.fixed_assets f
), calc as (
  select b.*,
         round((b.depreciable_amount / b.useful_life_months)::numeric, 2) as monthly_depreciation,
         round(least(b.depreciable_amount, b.elapsed_months * (b.depreciable_amount / b.useful_life_months))::numeric, 2) as accumulated_depreciation
  from base b
)
select c.*,
       round((c.cost - c.accumulated_depreciation)::numeric, 2) as net_book_value
from calc c;

alter table acct.fixed_assets enable row level security;
grant select on acct.fixed_asset_schedule to authenticated;
grant select, insert, update on acct.fixed_assets to authenticated;

drop policy if exists fixed_assets_read on acct.fixed_assets;
create policy fixed_assets_read on acct.fixed_assets for select to authenticated
  using (core.has_permission('finance.view'));
drop policy if exists fixed_assets_manage on acct.fixed_assets;
create policy fixed_assets_manage on acct.fixed_assets for insert to authenticated
  with check (core.has_permission('finance.post'));
drop policy if exists fixed_assets_update on acct.fixed_assets;
create policy fixed_assets_update on acct.fixed_assets for update to authenticated
  using (core.has_permission('finance.post'))
  with check (core.has_permission('finance.post'));

revoke all on function acct.touch_fixed_asset_updated_at() from public, anon, authenticated;

commit;
