-- Organisation chart: each employee's manager (employee ID).
-- PETTY CASH project, after phase23.sql. Safe to re-run.
alter table public.pay_employees add column if not exists reports_to text;
