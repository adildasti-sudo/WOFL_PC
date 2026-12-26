-- Packing sizes per item. Run in the PETTY CASH project, after phase13.sql. Safe to re-run.
alter table public.items add column if not exists units jsonb not null default '[]';
