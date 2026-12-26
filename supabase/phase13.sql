-- Item descriptions for purchase orders. Run in the PETTY CASH project, after phase12.sql. Safe to re-run.
alter table public.items add column if not exists description text;
