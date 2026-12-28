-- Item and account lines on bills. Run in the CASH DESK project, after app16.sql. Safe to re-run.
alter table public.cd_bills
  add column if not exists lines jsonb not null default '[]',
  add column if not exists account_lines jsonb not null default '[]',
  add column if not exists vat_rate numeric(5,2) not null default 0;
