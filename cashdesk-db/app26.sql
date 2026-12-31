-- Aggregator settlement allocation bridge.
-- Links bank receipts to the statement days that generated them without copying sales.

begin;
create schema if not exists fin;
create table if not exists fin.settlement_allocations (
  id uuid primary key default gen_random_uuid(),
  bank_id bigint not null references public.cd_bank(id) on delete restrict,
  statement_id bigint not null references public.cd_statements(id) on delete restrict,
  allocated_amount numeric(14,2) not null check (allocated_amount > 0),
  notes text not null default '',
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (bank_id, statement_id)
);
create index if not exists fin_settlement_allocations_bank_idx on fin.settlement_allocations(bank_id);
create index if not exists fin_settlement_allocations_statement_idx on fin.settlement_allocations(statement_id);
alter table fin.settlement_allocations enable row level security;
grant usage on schema fin to authenticated;
grant select, insert, update, delete on fin.settlement_allocations to authenticated;
drop policy if exists settlement_allocations_read on fin.settlement_allocations;
create policy settlement_allocations_read on fin.settlement_allocations for select to authenticated using (core.has_permission('finance.view'));
drop policy if exists settlement_allocations_manage on fin.settlement_allocations;
create policy settlement_allocations_manage on fin.settlement_allocations for all to authenticated using (core.has_permission('finance.post')) with check (core.has_permission('finance.post'));
commit;
