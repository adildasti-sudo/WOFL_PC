-- Match a bank entry to a planned payment. Run ONCE, after app7.sql.
alter table public.cd_bank add column if not exists plan_id bigint references public.cd_plan(id) on delete set null;
