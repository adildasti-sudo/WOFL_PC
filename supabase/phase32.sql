-- Phase 32: dedicated payroll access control and canonical ERP branch IDs.
-- Run in the PETTY CASH project after phase31.sql. Safe to re-run.

begin;

create table if not exists public.payroll_access(
  user_id uuid primary key references auth.users(id) on delete cascade,
  access text not null default 'viewer' check(access in ('viewer','manager')),
  active boolean not null default true,
  assigned_by uuid references auth.users(id) on delete set null,
  assigned_at timestamptz not null default now()
);
alter table public.payroll_access enable row level security;
revoke all on public.payroll_access from public, anon, authenticated;
grant select, insert, update, delete on public.payroll_access to authenticated;
drop policy if exists payroll_access_admin on public.payroll_access;
create policy payroll_access_admin on public.payroll_access for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

create or replace function public.is_payroll_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_admin()
      or exists (
        select 1 from public.payroll_access a
        where a.user_id = auth.uid() and a.active
      )
$$;
revoke all on function public.is_payroll_admin() from public, anon;
grant execute on function public.is_payroll_admin() to authenticated;

alter table public.pay_employees add column if not exists erp_branch_id text;
alter table public.payslips add column if not exists erp_branch_id text;
create index if not exists pay_employees_erp_branch_idx on public.pay_employees(erp_branch_id, employee_name);
create index if not exists payslips_period_erp_branch_idx on public.payslips(period, erp_branch_id, employee_name);

do $$
declare
  t text;
  p record;
  tables text[] := array[
    'pay_employees','payslips','pay_leave','pay_schedules','pay_skips',
    'pay_receipts','pay_employers','pay_company','pay_lines'
  ];
begin
  foreach t in array tables loop
    if to_regclass(format('public.%I', t)) is null then continue; end if;
    execute format('alter table public.%I enable row level security', t);
    for p in select policyname from pg_policies where schemaname='public' and tablename=t loop
      execute format('drop policy if exists %I on public.%I', p.policyname, t);
    end loop;
    if t = 'payslips' then
      execute format('create policy payroll_read on public.%I for select to authenticated using (public.is_payroll_admin() or (recipient = (select auth.uid()) and published_at is not null))', t);
      execute format('create policy payroll_write on public.%I for insert to authenticated with check (public.is_payroll_admin())', t);
      execute format('create policy payroll_update on public.%I for update to authenticated using (public.is_payroll_admin()) with check (public.is_payroll_admin())', t);
      execute format('create policy payroll_delete on public.%I for delete to authenticated using (public.is_payroll_admin())', t);
    else
      execute format('create policy payroll_all on public.%I for all to authenticated using (public.is_payroll_admin()) with check (public.is_payroll_admin())', t);
    end if;
  end loop;
end $$;

commit;
