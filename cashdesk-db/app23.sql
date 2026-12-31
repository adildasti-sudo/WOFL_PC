-- WOFL ERP foundation (Finance Desk project)
-- Safe to run more than once. This is additive: existing cd_* tables and data
-- remain the source of truth until the ledger migration is tested.
--
-- Free-tier architecture:
--   * Keep the existing Finance Desk project as the ERP core project.
--   * Keep the existing Petty Cash project/sign-in during the migration period.
--   * Add only small relational master/control tables; do not duplicate every
--     transaction or introduce a third Supabase project.

begin;

create extension if not exists pgcrypto;
create schema if not exists core;
create schema if not exists procurement;

-- ---------- Company and organisation ---------------------------------------
create table if not exists core.company (
  id smallint primary key default 1 check (id = 1),
  legal_name text not null,
  trade_name text not null,
  currency_code text not null default 'AED' check (currency_code ~ '^[A-Z]{3}$'),
  timezone text not null default 'Asia/Dubai',
  financial_year_start date not null default make_date(extract(year from current_date)::int, 1, 1),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

insert into core.company (id, legal_name, trade_name)
select 1,
       coalesce(nullif(s.value ->> 'name', ''), 'WOFL'),
       coalesce(nullif(s.value ->> 'name', ''), 'WOFL')
from public.cd_setup s
where s.key = 'company'
on conflict (id) do nothing;

insert into core.company (id, legal_name, trade_name)
select 1, 'WOFL', 'WOFL'
where not exists (select 1 from core.company where id = 1)
on conflict (id) do nothing;

create table if not exists core.branches (
  id uuid primary key default gen_random_uuid(),
  company_id smallint not null default 1 references core.company(id),
  code text not null unique,
  name text not null unique,
  address jsonb not null default '{}'::jsonb,
  manager_user_id uuid references auth.users(id) on delete set null,
  opened_on date,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Cash Desk already stores branch names in cd_setup. Preserve those names and
-- create stable codes without requiring a manual data-entry pass.
insert into core.branches (company_id, code, name, active)
select 1,
       'BR-' || upper(substr(md5(lower(btrim(x.name))), 1, 8)),
       btrim(x.name),
       not exists (
         select 1 from jsonb_array_elements_text(
           case when jsonb_typeof((select value from public.cd_setup where key = 'inactive')) = 'array'
             then (select value from public.cd_setup where key = 'inactive')
             else '[]'::jsonb end
         ) i
         where lower(i) = lower(btrim(x.name))
       )
from public.cd_setup s
cross join lateral jsonb_array_elements_text(
  case when jsonb_typeof(s.value) = 'array' then s.value else '[]'::jsonb end
) x(name)
where s.key = 'branches'
  and jsonb_typeof(s.value) = 'array'
  and btrim(x.name) <> ''
on conflict (name) do nothing;

create table if not exists core.departments (
  id uuid primary key default gen_random_uuid(),
  company_id smallint not null default 1 references core.company(id),
  code text not null unique,
  name text not null unique,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------- Roles and database-enforced permissions ------------------------
create table if not exists core.roles (
  code text primary key,
  name text not null,
  description text not null default '',
  active boolean not null default true,
  created_at timestamptz not null default now()
);

insert into core.roles (code, name, description) values
  ('owner', 'Owner', 'Full access, including controlled period reopening'),
  ('admin', 'Admin', 'Company setup, users, roles and controls'),
  ('finance_manager', 'Finance manager', 'Finance, accounting and approvals'),
  ('accountant', 'Accountant', 'Journals, ledgers, reconciliation and reports'),
  ('cashier', 'Cashier', 'Sales, deposits and branch cash operations'),
  ('procurement_officer', 'Procurement officer', 'Vendors, requests, orders and receipts'),
  ('branch_manager', 'Branch manager', 'Own branch requests, approvals and reports'),
  ('staff', 'Staff', 'Own claims, petty cash, leave and payslips'),
  ('auditor', 'Auditor', 'Read and export only')
on conflict (code) do update set name = excluded.name, description = excluded.description;

create table if not exists core.permissions (
  code text primary key,
  module text not null,
  action text not null,
  description text not null default '',
  unique (module, action)
);

insert into core.permissions (code, module, action, description) values
  ('company.view', 'company', 'view', 'Read company and branch master data'),
  ('company.manage', 'company', 'manage', 'Create and change company master data'),
  ('users.manage', 'users', 'manage', 'Invite, approve, deactivate and assign users'),
  ('roles.manage', 'roles', 'manage', 'Manage roles and permissions'),
  ('audit.view', 'audit', 'view', 'Read the central audit trail'),
  ('attachments.manage', 'documents', 'manage', 'Upload and view document attachments'),
  ('finance.view', 'finance', 'view', 'Read Finance Desk records'),
  ('finance.post', 'finance', 'post', 'Create finance records'),
  ('finance.approve', 'finance', 'approve', 'Approve finance records'),
  ('finance.close_period', 'finance', 'close_period', 'Lock and reopen financial periods'),
  ('procurement.view', 'procurement', 'view', 'Read procurement records'),
  ('procurement.create', 'procurement', 'create', 'Create requests and purchase documents'),
  ('procurement.approve', 'procurement', 'approve', 'Approve procurement documents'),
  ('reports.view', 'reports', 'view', 'Read reports'),
  ('reports.export', 'reports', 'export', 'Export reports'),
  ('people.view', 'people', 'view', 'Read employee and leave records'),
  ('payroll.manage', 'payroll', 'manage', 'Prepare and approve payroll')
on conflict (code) do update set description = excluded.description;

create table if not exists core.role_permissions (
  role_code text not null references core.roles(code) on delete cascade,
  permission_code text not null references core.permissions(code) on delete cascade,
  primary key (role_code, permission_code)
);

insert into core.role_permissions (role_code, permission_code)
select 'owner', code from core.permissions
on conflict do nothing;

insert into core.role_permissions (role_code, permission_code) values
  ('admin', 'company.view'), ('admin', 'company.manage'), ('admin', 'users.manage'), ('admin', 'roles.manage'), ('admin', 'audit.view'), ('admin', 'attachments.manage'),
  ('finance_manager', 'company.view'), ('finance_manager', 'finance.view'), ('finance_manager', 'finance.post'), ('finance_manager', 'finance.approve'), ('finance_manager', 'finance.close_period'), ('finance_manager', 'procurement.view'), ('finance_manager', 'procurement.approve'), ('finance_manager', 'reports.view'), ('finance_manager', 'reports.export'), ('finance_manager', 'people.view'), ('finance_manager', 'payroll.manage'),
  ('accountant', 'company.view'), ('accountant', 'finance.view'), ('accountant', 'finance.post'), ('accountant', 'reports.view'), ('accountant', 'reports.export'), ('accountant', 'audit.view'),
  ('cashier', 'company.view'), ('cashier', 'finance.view'), ('cashier', 'finance.post'), ('cashier', 'reports.view'),
  ('procurement_officer', 'company.view'), ('procurement_officer', 'procurement.view'), ('procurement_officer', 'procurement.create'), ('procurement_officer', 'reports.view'),
  ('branch_manager', 'company.view'), ('branch_manager', 'finance.view'), ('branch_manager', 'finance.post'), ('branch_manager', 'finance.approve'), ('branch_manager', 'procurement.view'), ('branch_manager', 'procurement.create'), ('branch_manager', 'reports.view'),
  ('staff', 'company.view'), ('staff', 'people.view'),
  ('auditor', 'company.view'), ('auditor', 'finance.view'), ('auditor', 'procurement.view'), ('auditor', 'reports.view'), ('auditor', 'reports.export'), ('auditor', 'audit.view')
on conflict do nothing;

create table if not exists core.user_roles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role_code text not null references core.roles(code),
  active boolean not null default true,
  assigned_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Existing Finance Desk admins keep access while roles are introduced.
insert into core.user_roles (user_id, role_code)
select user_id, 'owner' from public.cashdesk_admins
on conflict (user_id) do nothing;

create table if not exists core.user_branches (
  user_id uuid not null references auth.users(id) on delete cascade,
  branch_id uuid not null references core.branches(id) on delete cascade,
  primary key (user_id, branch_id)
);

create or replace function core.has_permission(p_permission text)
returns boolean language sql stable security invoker set search_path = core, public as $$
  select exists (
    select 1
    from core.user_roles ur
    left join core.role_permissions rp on rp.role_code = ur.role_code
    where ur.user_id = (select auth.uid())
      and ur.active
      and (ur.role_code = 'owner' or rp.permission_code = p_permission)
  ) or exists (
    select 1 from public.cashdesk_admins a
    where a.user_id = (select auth.uid())
  )
$$;

-- ---------- Audit, numbering and attachments -------------------------------
create table if not exists core.audit_log (
  id bigint generated by default as identity primary key,
  occurred_at timestamptz not null default now(),
  actor_user_id uuid references auth.users(id) on delete set null,
  action text not null,
  entity_schema text not null,
  entity_table text not null,
  entity_id text,
  before_data jsonb,
  after_data jsonb,
  metadata jsonb not null default '{}'::jsonb
);
create index if not exists core_audit_log_occurred_idx on core.audit_log (occurred_at desc);
create index if not exists core_audit_log_entity_idx on core.audit_log (entity_schema, entity_table, entity_id);

create table if not exists core.document_sequences (
  document_type text not null,
  branch_id uuid references core.branches(id) on delete restrict,
  prefix text not null default '',
  next_number bigint not null default 1 check (next_number > 0),
  active boolean not null default true,
  primary key (document_type, branch_id)
);

create table if not exists core.attachments (
  id uuid primary key default gen_random_uuid(),
  entity_schema text not null,
  entity_table text not null,
  entity_id text not null,
  file_path text not null,
  file_name text not null,
  mime_type text not null,
  size_bytes bigint not null check (size_bytes >= 0),
  uploaded_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now()
);
create index if not exists core_attachments_entity_idx on core.attachments (entity_schema, entity_table, entity_id);

-- ---------- Procurement costing without inventory --------------------------
create table if not exists procurement.vendor_price_history (
  id uuid primary key default gen_random_uuid(),
  vendor_id bigint not null references public.cd_suppliers(id) on delete restrict,
  item_label text not null,
  vendor_sku text,
  unit text not null default 'each',
  unit_price numeric(14,4) not null check (unit_price >= 0),
  currency_code text not null default 'AED' check (currency_code ~ '^[A-Z]{3}$'),
  quoted_on date not null default current_date,
  valid_from date not null default current_date,
  valid_to date,
  source_ref text,
  notes text not null default '',
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  check (valid_to is null or valid_to >= valid_from)
);
create index if not exists procurement_vendor_price_vendor_idx on procurement.vendor_price_history (vendor_id, item_label, valid_from desc);

-- ---------- RLS and grants --------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['company','branches','departments','roles','permissions','role_permissions','user_roles','user_branches','audit_log','document_sequences','attachments'] loop
    execute format('alter table core.%I enable row level security', t);
  end loop;
end $$;
alter table procurement.vendor_price_history enable row level security;

grant usage on schema core, procurement to authenticated;
grant select, insert, update on core.company, core.branches, core.departments, core.roles, core.permissions, core.role_permissions, core.user_roles, core.user_branches, core.document_sequences to authenticated;
grant select on core.audit_log to authenticated;
grant select, insert on core.attachments to authenticated;
grant select, insert, update on procurement.vendor_price_history to authenticated;

drop policy if exists company_read on core.company;
create policy company_read on core.company for select to authenticated using (core.has_permission('company.view'));
drop policy if exists company_manage on core.company;
create policy company_manage on core.company for update to authenticated using (core.has_permission('company.manage')) with check (core.has_permission('company.manage'));

do $$
declare t text;
begin
  foreach t in array array['branches','departments','document_sequences'] loop
    execute format('drop policy if exists %1$s_read on core.%1$I', t);
    execute format('create policy %1$s_read on core.%1$I for select to authenticated using (core.has_permission(''company.view''))', t);
    execute format('drop policy if exists %1$s_manage on core.%1$I', t);
    execute format('drop policy if exists %1$s_update on core.%1$I', t);
    execute format('create policy %1$s_manage on core.%1$I for insert to authenticated with check (core.has_permission(''company.manage''))', t);
    execute format('create policy %1$s_update on core.%1$I for update to authenticated using (core.has_permission(''company.manage'')) with check (core.has_permission(''company.manage''))', t);
  end loop;
end $$;

-- Role and permission definitions are not private data. Keeping their read
-- policy open to signed-in users avoids an RLS recursion when has_permission()
-- checks role_permissions.
drop policy if exists roles_read on core.roles;
create policy roles_read on core.roles for select to authenticated using (true);
drop policy if exists permissions_read on core.permissions;
create policy permissions_read on core.permissions for select to authenticated using (true);
drop policy if exists role_permissions_read on core.role_permissions;
create policy role_permissions_read on core.role_permissions for select to authenticated using (true);
drop policy if exists roles_manage on core.roles;
create policy roles_manage on core.roles for insert to authenticated with check (core.has_permission('roles.manage'));
drop policy if exists roles_update on core.roles;
create policy roles_update on core.roles for update to authenticated using (core.has_permission('roles.manage')) with check (core.has_permission('roles.manage'));
drop policy if exists permissions_manage on core.permissions;
create policy permissions_manage on core.permissions for insert to authenticated with check (core.has_permission('roles.manage'));
drop policy if exists permissions_update on core.permissions;
create policy permissions_update on core.permissions for update to authenticated using (core.has_permission('roles.manage')) with check (core.has_permission('roles.manage'));
drop policy if exists role_permissions_manage on core.role_permissions;
create policy role_permissions_manage on core.role_permissions for all to authenticated using (core.has_permission('roles.manage')) with check (core.has_permission('roles.manage'));

drop policy if exists user_roles_read on core.user_roles;
create policy user_roles_read on core.user_roles for select to authenticated
  using (user_id = (select auth.uid()) or public.is_cashdesk_admin());
drop policy if exists user_roles_manage on core.user_roles;
create policy user_roles_manage on core.user_roles for all to authenticated
  using (core.has_permission('users.manage') or public.is_cashdesk_admin())
  with check (core.has_permission('users.manage') or public.is_cashdesk_admin());

drop policy if exists user_branches_read on core.user_branches;
create policy user_branches_read on core.user_branches for select to authenticated
  using (user_id = (select auth.uid()) or core.has_permission('users.manage'));
drop policy if exists user_branches_manage on core.user_branches;
create policy user_branches_manage on core.user_branches for all to authenticated
  using (core.has_permission('users.manage')) with check (core.has_permission('users.manage'));

drop policy if exists audit_read on core.audit_log;
create policy audit_read on core.audit_log for select to authenticated using (core.has_permission('audit.view'));

drop policy if exists attachment_read on core.attachments;
create policy attachment_read on core.attachments for select to authenticated
  using (uploaded_by = (select auth.uid()) or core.has_permission('attachments.manage'));
drop policy if exists attachment_insert on core.attachments;
create policy attachment_insert on core.attachments for insert to authenticated
  with check (uploaded_by = (select auth.uid()) and core.has_permission('attachments.manage'));

drop policy if exists vendor_price_read on procurement.vendor_price_history;
create policy vendor_price_read on procurement.vendor_price_history for select to authenticated
  using (core.has_permission('procurement.view'));
drop policy if exists vendor_price_write on procurement.vendor_price_history;
create policy vendor_price_write on procurement.vendor_price_history for insert to authenticated
  with check (core.has_permission('procurement.create'));
drop policy if exists vendor_price_update on procurement.vendor_price_history;
create policy vendor_price_update on procurement.vendor_price_history for update to authenticated
  using (core.has_permission('procurement.create')) with check (core.has_permission('procurement.create'));

commit;
