-- Payroll in Cash Desk. Run in the PETTY CASH project, after phase10.sql. Safe to re-run.
create table if not exists public.pay_employees(
  id uuid primary key default gen_random_uuid(),
  employee_code text not null unique check(btrim(employee_code)<>''),
  employee_name text not null check(btrim(employee_name)<>''),
  designation text, join_date date,
  basic numeric(14,2) not null default 0 check(basic>=0),
  housing numeric(14,2) not null default 0 check(housing>=0),
  transport numeric(14,2) not null default 0 check(transport>=0),
  other numeric(14,2) not null default 0 check(other>=0),
  advance_total numeric(14,2) not null default 0 check(advance_total>=0),
  advance_monthly numeric(14,2) not null default 0 check(advance_monthly>=0),
  bank text, iban text, recipient uuid,
  active boolean not null default true);
alter table public.pay_employees enable row level security;
revoke all on public.pay_employees from public, anon, authenticated;
grant select, insert, update, delete on public.pay_employees to authenticated;
drop policy if exists admin_all on public.pay_employees;
create policy admin_all on public.pay_employees for all to authenticated using(public.is_admin()) with check(public.is_admin());
drop trigger if exists log_master_change on public.pay_employees;
create trigger log_master_change after insert or update or delete on public.pay_employees for each row execute function public.log_master_change();
alter table public.payslips add column if not exists paid_at date;
