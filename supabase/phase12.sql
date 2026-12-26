-- Phase 12: merged vendors. Run in the PETTY CASH project after phase11.sql. Safe to re-run.
-- Old expenses are not rewritten: the duplicate points to the vendor that is kept.
alter table public.vendors add column if not exists merged_into uuid references public.vendors(id);
