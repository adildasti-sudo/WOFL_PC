-- WOFL ERP approval rules
-- Safe to run more than once. Rules are configuration only; posting code will
-- consume them in the approval-engine phase.

begin;

create table if not exists core.approval_rules (
  id uuid primary key default gen_random_uuid(),
  document_type text not null check (document_type in ('bill','payment','purchase_request','purchase_order','journal','payroll','petty_topup','petty_claim')),
  branch_id uuid references core.branches(id) on delete restrict,
  min_amount numeric(14,2) not null default 0 check (min_amount >= 0),
  max_amount numeric(14,2),
  approver_role text not null references core.roles(code),
  sequence_no integer not null default 1 check (sequence_no > 0),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (max_amount is null or max_amount >= min_amount),
  unique (document_type, branch_id, min_amount, sequence_no)
);

create index if not exists core_approval_rules_lookup_idx
  on core.approval_rules (document_type, branch_id, min_amount, max_amount)
  where active;

create or replace function core.touch_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = clock_timestamp();
  return new;
end;
$$;
revoke all on function core.touch_updated_at() from public, anon, authenticated;

alter table core.approval_rules enable row level security;
grant select, insert, update on core.approval_rules to authenticated;

drop policy if exists approval_rules_read on core.approval_rules;
create policy approval_rules_read on core.approval_rules for select to authenticated
  using (core.has_permission('company.view'));
drop policy if exists approval_rules_manage on core.approval_rules;
create policy approval_rules_manage on core.approval_rules for all to authenticated
  using (core.has_permission('users.manage') or core.has_permission('roles.manage'))
  with check (core.has_permission('users.manage') or core.has_permission('roles.manage'));

drop trigger if exists touch_approval_rules on core.approval_rules;
create trigger touch_approval_rules before update on core.approval_rules
  for each row execute function core.touch_updated_at();

commit;
