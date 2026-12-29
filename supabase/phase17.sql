-- Employee profiles. Run in the PETTY CASH project, after phase16.sql. Safe to re-run.
alter table public.pay_employees add column if not exists phone text;
alter table public.pay_employees add column if not exists email text;
alter table public.pay_employees add column if not exists cycles_done int not null default 0 check(cycles_done>=0);
