-- Phase 11: Credit vendors are hidden from Petty Cash. Run in the PETTY CASH project before publishing. Safe to re-run.
alter table public.vendors add column if not exists credit boolean not null default false;
