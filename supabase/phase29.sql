-- Item posting-account linkage for mixed direct bills.
-- Run after phase28.sql in the Petty Cash project. The value is the stable ERP
-- account code because the current migration keeps Petty Cash and Finance Desk
-- in separate Supabase projects; direct-bill posting resolves that code to the
-- Finance Desk acct.accounts row at entry time.
alter table public.items
  add column if not exists posting_account_code text;

alter table public.items
  drop constraint if exists items_posting_account_code_not_blank;
alter table public.items
  add constraint items_posting_account_code_not_blank
  check (posting_account_code is null or btrim(posting_account_code) <> '');

create index if not exists items_posting_account_code_idx
  on public.items(posting_account_code)
  where posting_account_code is not null;

comment on column public.items.posting_account_code is
  'ERP acct.accounts.code used when the item is posted on a purchase order or direct vendor bill';
