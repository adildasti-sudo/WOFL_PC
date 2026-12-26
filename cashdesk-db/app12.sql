-- Full purchase orders. Run in the CASH DESK project, after app11.sql. Safe to re-run.
alter table public.cd_pos
  add column if not exists lines jsonb not null default '[]', add column if not exists vat_rate numeric(5,2) not null default 0,
  add column if not exists delivery_date date, add column if not exists deliver_to text,
  add column if not exists terms text, add column if not exists quote_ref text,
  add column if not exists cancelled boolean not null default false;
