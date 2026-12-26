-- Vendors: Cash or Credit, and profile details. Run in the CASH DESK project, after app8.sql. Safe to re-run.
alter table public.cd_suppliers
  add column if not exists pay_type text not null default 'Credit' check (pay_type in ('Cash','Credit')),
  add column if not exists trn text, add column if not exists not_vat boolean not null default false,
  add column if not exists contact_name text, add column if not exists phone text, add column if not exists address text,
  add column if not exists active boolean not null default true,
  add column if not exists petty_id uuid unique;
