-- WPS salary file (SIF). Run in the PETTY CASH project, after phase18.sql. Safe to re-run.
alter table public.pay_employees add column if not exists mol_id text;
alter table public.pay_employees add column if not exists routing_code text;
create table if not exists public.pay_company(
  id int primary key default 1 check(id=1),
  employer_id text, routing_code text);
alter table public.pay_company enable row level security;
revoke all on public.pay_company from public, anon, authenticated;
grant select, insert, update on public.pay_company to authenticated;
drop policy if exists admin_all on public.pay_company;
create policy admin_all on public.pay_company for all to authenticated using(public.is_admin()) with check(public.is_admin());
