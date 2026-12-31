-- Payroll branch attribution. Run in the PETTY CASH project after phase27.sql.
-- Additive and safe to re-run; existing staff and payslips remain valid.
alter table public.pay_employees add column if not exists branch text;
alter table public.payslips add column if not exists branch text;
create index if not exists pay_employees_branch_idx on public.pay_employees(branch, employee_name);
create index if not exists payslips_period_branch_idx on public.payslips(period, branch, employee_name);

-- UOM master deletion for unused units. Items remain history-safe and are deactivated instead.
grant delete on public.uoms to authenticated;
drop policy if exists d on public.uoms;
create policy d on public.uoms for delete to authenticated using (public.is_admin());
